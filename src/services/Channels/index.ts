import { Nullable } from "@/arch/services/types";
import { ChannelUnavailableError } from "./ChannelUnavailableError";

// export type ChannelID = string | number;
export type ChannelID = string | number;

export type ChannelState = "idle" | "connected" | "unavailable";
export type ChannelKind = "ws" | "http";

type ChannelOptions = {
  id: ChannelID;
  url: string;
};

interface HttpChannelOptions extends ChannelOptions {
  defaultHeaders: Record<string, string>;
}
interface WsChannelOptions extends ChannelOptions {}

export abstract class Channel {
  // задаётся в наследнике: readonly kind = 'http' | 'ws'
  abstract readonly kind: ChannelKind;

  // приватные хранилища
  private readonly _id: ChannelID;
  private readonly _url: string;

  protected _state: ChannelState = "idle";
  private _lastOkAt?: number;
  private _lastLatencyMs?: number;
  private _lastFailAt?: number;

  constructor(options: ChannelOptions) {
    this._id = options.id;
    this._url = options.url;
  }

  // ===== публичное ЧТЕНИЕ =====
  get id(): ChannelID {
    return this._id;
  } // никто не меняет
  get url(): string {
    return this._url;
  } // никто не меняет
  get state(): ChannelState {
    return this._state;
  } // снаружи — только read
  get lastOkAt(): number | undefined {
    return this._lastOkAt;
  }
  get lastLatencyMs(): number | undefined {
    return this._lastLatencyMs;
  }
  get lastFailAt(): number | undefined {
    return this._lastFailAt;
  }

  // ===== запись только для потомков =====
  protected set state(v: ChannelState) {
    this._state = v;
  }
  protected set lastOkAt(v: number | undefined) {
    this._lastOkAt = v;
  }
  protected set lastLatencyMs(v: number | undefined) {
    this._lastLatencyMs = v;
  }
  protected set lastFailAt(v: number | undefined) {
    this._lastFailAt = v;
  }

  // абстрактные операции
  abstract connect(): Promise<void>;
  abstract disconnect(reason?: string): Promise<void>;
  // abstract request<T = unknown>(path: string, init?: ReqInit): Promise<T>;
}

export class HttpChannel extends Channel {
  private defaultHeaders?: Record<string, string>;
  readonly kind = "http" as const;

  constructor(options: HttpChannelOptions) {
    super(options);
    this.defaultHeaders = options.defaultHeaders;
  }

  async connect(): Promise<void> {
    const started = Date.now();

    try {
      const res = await fetch(this.url, {
        method: "GET",
        headers: this.defaultHeaders,
      });

      const latency = Date.now() - started;

      if (res.ok) {
        this.state = "idle";
        this.lastOkAt = Date.now();
        this.lastLatencyMs = latency;
        return;
      }
      this.state = "unavailable";
      this.lastFailAt = Date.now();
      throw ChannelUnavailableError.fromResponse(res);
    } catch (error) {
      this.state = "unavailable";
      this.lastFailAt = Date.now();
      throw ChannelUnavailableError.fromNetwork(error);
    }
  }

  // NOTE: управляемое отключение HTTP — просто вернуть канал в готовность
  async disconnect(): Promise<void> {
    this.state = "idle";
    return;
  }
}

export class WsChannel extends Channel {
  private socket: Nullable<WebSocket> = null;
  private connecting: Nullable<Promise<void>> = null;
  private closedByUs: boolean = false;
  readonly kind = "ws" as const;

  constructor(options: WsChannelOptions) {
    super(options);
  }

  async connect(): Promise<void> {
    // уже открыт — просто подтверждаем готовность
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.state = "idle";
      return;
    }

    // уже идёт открытие — возвращаем тот же промис
    if (this.connecting) return this.connecting;

    // старт нового соединения
    this.socket = new WebSocket(this.url);
    const started = Date.now();

    this.connecting = new Promise((resolve, reject) => {
      const ws = this.socket!;

      const cleanup = () => {
        ws.onopen = null;
        ws.onerror = null;
        ws.onclose = null;
        this.connecting = null;
      };

      ws.onopen = () => {
        this.state = "idle";
        this.lastOkAt = Date.now();
        this.lastLatencyMs = Date.now() - started;
        cleanup();
        resolve();
      };

      ws.onerror = (event) => {
        this.state = "unavailable";
        this.lastFailAt = Date.now();
        cleanup();
        this.socket = null;
        reject(
          new ChannelUnavailableError("WebSocket error", {
            code: "WS_ERROR",
            cause: event,
          })
        );
      };

      // ВАЖНО: этот onclose действует только во время CONNECTING,
      // после open он удаляется в cleanup()
      ws.onclose = (event: CloseEvent) => {
        const byUs = this.closedByUs;
        this.closedByUs = false;

        this.socket = null;
        cleanup();

        if (byUs) {
          this.state = "idle"; // нормальное закрытие по нашей инициативе
          resolve(); // не считаем это провалом connect()
        } else {
          this.state = "unavailable";
          reject(
            new ChannelUnavailableError("WebSocket closed", {
              status: event.code,
              code: `WS_CLOSE_${event.code}`,
              cause: event,
            })
          );
        }
      };
    });

    return this.connecting;
  }

  async disconnect(
    reason: "switch" | "shutdown" | "failure" = "switch"
  ): Promise<void> {
    // сокета нет — просто привести базовый статус и выйти
    if (!this.socket) {
      this.state = reason === "failure" ? "unavailable" : "idle";
      this.connecting = null;
      this.closedByUs = false;
      return;
    }

    const ws = this.socket;
    const desiredState: ChannelState =
      reason === "failure" ? "unavailable" : "idle";

    // ставим флаг, чтобы connect().onclose мог отличить "мы закрыли"
    this.closedByUs = reason !== "failure";

    // CASE 1: сокет ещё CONNECTING — не вешаем свой listener,
    // просто закрываем и ждём промис из connect(),
    // там onclose сам выставит корректный state (idle/unavailable) и очистит флаг.
    if (ws.readyState === WebSocket.CONNECTING) {
      try {
        ws.close(1000, reason);
      } catch {}
      if (this.connecting) await this.connecting;
      return;
    }

    // CASE 2: сокет OPEN — вешаем одноразовый listener и ждём close.
    if (ws.readyState === WebSocket.OPEN) {
      await new Promise<void>((resolve) => {
        const onClose = () => {
          this.socket = null;
          this.connecting = null;
          this.state = desiredState; // ставим state здесь (после OPEN cleanup-а нет)
          this.closedByUs = false;
          resolve();
        };

        ws.addEventListener("close", onClose, { once: true });
        try {
          ws.close(1000, reason);
        } catch {
          onClose(); // синхронное исключение — считаем закрытым
        }
      });
      return;
    }

    // CASE 3: CLOSING/CLOSED — подчиститься и выставить статус
    this.socket = null;
    this.connecting = null;
    this.state = desiredState;
    this.closedByUs = false;
  }
}
