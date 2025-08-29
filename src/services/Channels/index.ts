import { Nullable } from "@/utility-types";
import {
  ChannelUnavailableError,
  classifyHttpResponse,
  httpErrorFromNetwork,
  httpErrorFromResponse,
  wsCloseToError,
} from "./errors";

export type ChannelID = string | number;

export type TransportSignal =
  | { type: "network-up"; source: "ws" }
  | { type: "network-down"; source: "ws"; code?: number; wasClean?: boolean };

export type ChannelState = "idle" | "connected" | "unavailable";
export type ChannelKind = "ws" | "http";

type ReqMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type ReqInit = {
  method?: ReqMethod;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  switchPolicy?: "immediate" | "deferred";
};

type ChannelOptions = {
  id: ChannelID;
  url: string;
};

// TODO: сделать более строгим
export type ReqPath = `/${string}`;

interface HttpChannelOptions extends ChannelOptions {
  defaultHeaders: Record<string, string>;
}
interface WsChannelOptions extends ChannelOptions {}

export abstract class Channel {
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
  abstract request<T = unknown>(path: ReqPath, init?: ReqInit): Promise<T>;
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
        method: "GET", // при желании поменяй на HEAD или /health
        headers: this.defaultHeaders,
      });

      const latency = Date.now() - started;
      const kind = classifyHttpResponse(res);

      if (kind === "ok") {
        this.state = "idle";
        this.lastOkAt = Date.now();
        this.lastLatencyMs = latency;
        return;
      }

      if (kind === "business") {
        // сервер достижим: connect считается успешным
        this.state = "idle";
        this.lastOkAt = Date.now();
        this.lastLatencyMs = latency;
        return;
      }

      // transport → канал недоступен
      this.state = "unavailable";
      this.lastFailAt = Date.now();
      this.lastLatencyMs = latency;
      throw httpErrorFromResponse(res); // кидаем ChannelUnavailableError
    } catch (e: any) {
      if (e instanceof ChannelUnavailableError) throw e; // уже классифицировано как транспорт
      // сетевой/низкоуровневый сбой
      this.state = "unavailable";
      this.lastFailAt = Date.now();
      this.lastLatencyMs = Date.now() - started;
      throw httpErrorFromNetwork(e);
    }
  }

  // NOTE: управляемое отключение HTTP — просто вернуть канал в готовность
  async disconnect(): Promise<void> {
    this.state = "idle";
    return;
  }

  async request<T>(path: ReqPath, init: ReqInit = {}): Promise<T> {
    const started = Date.now();

    // URL + query
    const url = new URL(path, this.url);
    if (init.query) {
      for (const [k, v] of Object.entries(init.query)) {
        if (v === undefined) continue;
        url.searchParams.append(k, String(v));
      }
    }

    // method/headers/body
    const method = init.method ?? "GET";
    const headers: Record<string, string> = {
      ...(this.defaultHeaders ?? {}),
      ...(init.headers ?? {}),
    };

    let body: BodyInit | undefined;
    if (method !== "GET" && init.body !== undefined) {
      if (
        init.body instanceof FormData ||
        init.body instanceof URLSearchParams ||
        (typeof Blob !== "undefined" && init.body instanceof Blob)
      ) {
        body = init.body as any; // boundary заголовок поставит рантайм
      } else if (typeof init.body === "string") {
        body = init.body;
        if (!headers["Content-Type"]) headers["Content-Type"] = "text/plain";
      } else {
        body = JSON.stringify(init.body);
        if (!headers["Content-Type"])
          headers["Content-Type"] = "application/json";
      }
    }

    const ctrl =
      typeof AbortController !== "undefined"
        ? new AbortController()
        : undefined;
    let to: ReturnType<typeof setTimeout> | undefined;
    if (ctrl && init.timeoutMs && init.timeoutMs > 0) {
      to = setTimeout(() => ctrl.abort(), init.timeoutMs);
    }

    try {
      const res = await fetch(url.toString(), {
        method,
        headers,
        body,
        signal: ctrl?.signal,
      });
      const latency = Date.now() - started;
      const kind = classifyHttpResponse(res); // "ok" | "transport" | "business"

      if (kind === "ok") {
        this.state = "idle";
        this.lastOkAt = Date.now();
        this.lastLatencyMs = latency;

        // парсим ответ: JSON по content-type, иначе текст/пусто
        const contentType = res.headers.get("content-type") || "";
        if (contentType.includes("application/json")) {
          return (await res.json()) as T;
        }
        if (res.status === 204) return undefined as unknown as T;
        const text = await res.text().catch(() => "");
        return text as unknown as T;
      }

      if (kind === "transport") {
        this.state = "unavailable";
        this.lastFailAt = Date.now();
        this.lastLatencyMs = latency;
        throw httpErrorFromResponse(res); // ChannelUnavailableError
      }

      const text = await res.text().catch(() => "");
      const err = new Error(
        `HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`
      );
      (err as any).status = res.status;
      throw err;
    } catch (e: any) {
      // AbortError → TIMEOUT как транспортный сбой
      if (e?.name === "AbortError") {
        this.state = "unavailable";
        this.lastFailAt = Date.now();
        this.lastLatencyMs = Date.now() - started;
        throw new ChannelUnavailableError("TIMEOUT", {
          code: "TIMEOUT",
          cause: e,
        });
      }

      // сетевой/низкоуровневый кейс
      if (e instanceof ChannelUnavailableError) throw e;
      this.state = "unavailable";
      this.lastFailAt = Date.now();
      this.lastLatencyMs = Date.now() - started;
      throw httpErrorFromNetwork(e); // ChannelUnavailableError
    } finally {
      if (to) clearTimeout(to);
    }
  }
}

export class WsChannel extends Channel {
  private socket: Nullable<WebSocket> = null;
  private connecting: Nullable<Promise<void>> = null;
  private closedByUs: boolean = false;
  readonly kind = "ws" as const;
  private seq = 0;
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: unknown) => void }
  >();
  private handlersBoundFor: Nullable<WebSocket> = null;
  private echoCompat = process.env.NODE_ENV !== "production";
  public onTransportSignal?: (sig: TransportSignal) => void;

  constructor(options: WsChannelOptions) {
    super(options);
  }

  async connect(): Promise<void> {
    debugger;
    // уже открыт — готов
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.state = "idle";
      return;
    }

    // уже идёт открытие — отдаём тот же промис
    if (this.connecting) return this.connecting;

    const started = Date.now();
    this.socket = new WebSocket(this.url);

    this.connecting = new Promise<void>((resolve, reject) => {
      const ws = this.socket!;
      let settled = false;

      const cleanup = () => {
        ws.onopen = null;
        ws.onerror = null;
        ws.onclose = null;
        this.connecting = null;
      };

      ws.onopen = () => {
        debugger;

        if (settled) return;
        settled = true;
        this.state = "idle";
        this.lastOkAt = Date.now();
        this.lastLatencyMs = Date.now() - started;

        this.onTransportSignal?.({ type: "network-up", source: "ws" });

        cleanup();
        resolve();
      };

      ws.onerror = (event) => {
        debugger;

        // onerror в браузере малоинформативен, считаем как транспорт при коннекте
        if (settled) return;
        settled = true;
        this.state = "unavailable";
        this.lastFailAt = Date.now();

        this.onTransportSignal?.({ type: "network-down", source: "ws" });

        cleanup();
        this.socket = null;
        reject(
          new ChannelUnavailableError("WS_CONNECT", {
            code: "WS_CONNECT",
            cause: event,
          })
        );
      };

      // действует только в фазе CONNECTING (после open снимаем слушатели)
      ws.onclose = (ev: CloseEvent) => {
        debugger;

        if (settled) return;
        const byUs = this.closedByUs;
        this.closedByUs = false; // сбрасываем флаг на всякий

        // сигнал «down» при вероятной потере сети
        const likelyNetworkDown =
          ev.code === 1006 ||
          (!ev.wasClean && !byUs) ||
          (typeof navigator !== "undefined" &&
            "onLine" in navigator &&
            !navigator.onLine);

        if (likelyNetworkDown) {
          this.onTransportSignal?.({
            type: "network-down",
            source: "ws",
            code: ev.code,
            wasClean: ev.wasClean,
          });
        }

        // если закрыли мы сами во время коннекта — не считаем ошибкой
        if (byUs) {
          settled = true;
          this.state = "idle";
          cleanup();
          this.socket = null;
          resolve();
          return;
        }

        // классифицируем причину закрытия
        let err = wsCloseToError(ev); // null => 1000/1003/1007/1008 (не транспорт)
        // если сервер прислал 1000 до onopen — это тоже провал коннекта
        if (!err && ev.code === 1000) {
          err = new ChannelUnavailableError("WS_CLOSE", {
            code: "WS_CLOSE",
            cause: { code: ev.code, reason: ev.reason },
          });
        }

        settled = true;
        cleanup();
        this.socket = null;

        if (err) {
          // транспортная (или «ранний 1000») — помечаем недоступность
          this.state = "unavailable";
          this.lastFailAt = Date.now();
          reject(err);
        } else {
          // policy/protocol (1003/1007/1008): канал достижим, но подключение отклонено по правилам
          // коннект для нас неуспешен — отдаём обычную Error, чтобы менеджер не считать это транспортом
          this.state = "idle";
          const businessErr = new Error(`WS policy/protocol close: ${ev.code}`);
          (businessErr as any).wsCode = ev.code;
          reject(businessErr);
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

  async request<T = unknown>(path: string, init: ReqInit = {}): Promise<T> {
    // гарантируем соединение
    await this.connect();
    const ws = this.socket!;
    this.bindWsHandlers(ws);

    const id = ++this.seq;

    const started = Date.now();
    const frame = {
      type: "request",
      id,
      path,
      payload: init.body ?? null,
    };

    const timeoutMs =
      init.timeoutMs && init.timeoutMs > 0 ? init.timeoutMs : undefined;

    return new Promise<T>((resolve, reject) => {
      let to: ReturnType<typeof setTimeout> | undefined;

      // [timeout] врапперы, чтобы чистить таймер
      const settleOk = (data: unknown) => {
        if (to) clearTimeout(to);
        this.lastOkAt = Date.now();
        this.lastLatencyMs = Date.now() - started;
        resolve(data as T);
      };
      const settleErr = (err: unknown) => {
        if (to) clearTimeout(to);
        if (err instanceof ChannelUnavailableError) {
          this.state = "unavailable";
          this.lastFailAt = Date.now();
        } else {
          this.lastLatencyMs = Date.now() - started;
        }
        reject(err);
      };

      // регистрируем ожидание ответа
      this.pending.set(id, { resolve: settleOk, reject: settleErr });

      if (timeoutMs) {
        to = setTimeout(() => {
          this.pending.delete(id);
          this.state = "unavailable";
          this.lastFailAt = Date.now();
          settleErr(
            new ChannelUnavailableError("TIMEOUT", { code: "TIMEOUT" })
          );
        }, timeoutMs);
      }

      // отправляем фрейм
      try {
        ws.send(JSON.stringify(frame));
      } catch (e) {
        // если отправка не удалась — снимаем ожидание и считаем транспортной ошибкой
        this.pending.delete(id);
        if (to) clearTimeout(to);
        this.state = "unavailable";
        this.lastFailAt = Date.now();
        reject(
          new ChannelUnavailableError("WS_SEND", {
            code: "WS_CONNECT",
            cause: e,
          })
        );
      }
    });
  }

  private bindWsHandlers(ws: WebSocket) {
    if (this.handlersBoundFor === ws) return;
    // снять с прошлого сокета, если нужно
    if (this.handlersBoundFor) {
      this.handlersBoundFor.removeEventListener("message", this.onMessage);
      this.handlersBoundFor.removeEventListener("close", this.onClose);
    }
    ws.addEventListener("message", this.onMessage);
    ws.addEventListener("close", this.onClose);
    this.handlersBoundFor = ws;
  }

  private onMessage = (ev: MessageEvent) => {
    let msg: any;
    try {
      const raw =
        typeof ev.data === "string" ? ev.data : ev.data?.toString?.() ?? "";
      msg = JSON.parse(raw);
    } catch {
      return; // мусор — игнор
    }

    // 1) наш основной протокол: response
    if (msg && msg.type === "response" && typeof msg.id === "number") {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);

      if (msg.ok) {
        entry.resolve(msg.data);
      } else {
        const err = new Error(msg.error?.message ?? "WS RPC error");
        (err as any).status = msg.status;
        entry.reject(err);
      }
      return;
    }

    // 2) dev echo-совместимость (можно отключить, если не нужна)
    if (
      this.echoCompat &&
      msg &&
      msg.type === "request" &&
      typeof msg.id === "number"
    ) {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      entry.resolve(msg.payload ?? msg.data ?? msg);
      return;
    }

    // всё остальное — игнор
  };

  private onClose = (ev: CloseEvent) => {
    // классифицируем закрытие
    const err = wsCloseToError(ev); // вернёт ChannelUnavailableError для «транспорта» или null для policy/protocol/1000
    const pendings = Array.from(this.pending.values());
    this.pending.clear();

    if (err) {
      this.state = "unavailable";
      this.lastFailAt = Date.now();
      pendings.forEach((p) => p.reject(err));
    } else {
      // policy/protocol/нормальное закрытие — считаем как бизнес-ошибку для висящих запросов
      const e = new Error(`WS closed: ${ev.code}`);
      (e as any).wsCode = ev.code;
      pendings.forEach((p) => p.reject(e));
      this.state = "idle";
    }

    this.socket = null;
    this.handlersBoundFor = null;
  };
}
