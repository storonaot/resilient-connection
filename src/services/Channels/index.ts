import { Nullable } from "@/arch/services/types";
import { ChannelUnavailableError } from "./ChannelUnavailableError";

export type ChannelID = string | number;
export type ChannelState = "idle" | "connected" | "unavailable";

type ChannelOptions = {
  id: ChannelID;
  url: string;
};

interface HttpChannelOptions extends ChannelOptions {
  defaultHeaders: Record<string, string>;
}
interface WsChannelOptions extends ChannelOptions {}

export abstract class Channel {
  protected id: ChannelID;
  protected state: ChannelState = "idle";
  // TODO: проверять url тайпскриптом для разных типов каналов
  protected url: string;

  protected lastOkAt?: number;
  protected lastLatencyMs?: number;
  protected lastFailAt?: number;

  constructor(options: ChannelOptions) {
    this.id = options.id;
    this.url = options.url;
  }

  setAsActive() {
    this.state = "connected";
  }

  abstract connect(): Promise<void>;
  abstract disconnect(reason?: string): Promise<void>;
  // abstract request(): Promise<UnifiedResponse>;
}

export class HttpChannel extends Channel {
  private defaultHeaders?: Record<string, string>;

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
      } else {
        this.state = "unavailable";
        this.lastFailAt = Date.now();
        throw ChannelUnavailableError.fromResponse(res);
      }
    } catch (error) {
      this.state = "unavailable";
      this.lastFailAt = Date.now();

      throw ChannelUnavailableError.fromNetwork(error);
    }
  }

  async disconnect(): Promise<void> {
    this.state = "idle";
    return Promise.resolve();
  }
}

export class WsChannel extends Channel {
  socket: Nullable<WebSocket> = null;
  connecting: Nullable<Promise<void>> = null;
  closedByUs: boolean = false;

  constructor(options: WsChannelOptions) {
    super(options);
  }

  async connect(): Promise<void> {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.state = "idle";
      return;
    }

    if (this.connecting) return this.connecting;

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

      ws.onerror = (evt) => {
        this.state = "unavailable";
        this.lastFailAt = Date.now();
        cleanup();
        this.socket = null;
        reject(
          new ChannelUnavailableError("WebSocket error", {
            code: "WS_ERROR",
            cause: evt,
          })
        );
      };

      ws.onclose = (event: CloseEvent) => {
        const closedByUs = this.closedByUs;
        this.closedByUs = false;

        this.socket = null;
        cleanup();

        if (closedByUs) {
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
    if (!this.socket) {
      this.state = reason === "failure" ? "unavailable" : "idle";
      this.connecting = null;
      this.closedByUs = false;
      return;
    }

    const ws = this.socket;
    const duringConnect = !!this.connecting; // <— ключ
    const desired: ChannelState = reason === "failure" ? "unavailable" : "idle";

    // ставим флаг, чтобы connect().onclose мог отличить "мы закрыли"
    this.closedByUs = reason !== "failure";

    if (
      ws.readyState === WebSocket.OPEN ||
      ws.readyState === WebSocket.CONNECTING
    ) {
      await new Promise<void>((resolve) => {
        const onClose = () => {
          // общий клинап
          this.socket = null;
          this.connecting = null;

          // если НЕ во время connect(), именно здесь выставляем состояние и сбрасываем флаг
          if (!duringConnect) {
            this.state = desired;
            this.closedByUs = false;
          }
          resolve();
        };

        ws.addEventListener("close", onClose, { once: true });
        try {
          ws.close(1000, reason);
        } catch {
          onClose();
        }
      });
      return;
    }

    // CLOSING / CLOSED — уже закрывается/закрыт: подчиститься и выставить статус
    this.socket = null;
    this.connecting = null;
    this.state = desired;
    this.closedByUs = false;
  }
}
