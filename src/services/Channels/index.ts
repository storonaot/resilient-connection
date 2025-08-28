import { Nullable } from "@/arch/services/types";
import {
  ChannelUnavailableError,
  classifyHttpResponse,
  httpErrorFromNetwork,
  httpErrorFromResponse,
  wsCloseToError,
} from "./errors";

// export type ChannelID = string | number;
export type ChannelID = string | number;

export type ChannelState = "idle" | "connected" | "unavailable";
export type ChannelKind = "ws" | "http";

type RecMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type ReqInit = {
  method?: RecMethod;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  body?: unknown;
  // timeoutMs?: number;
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
        init.body instanceof Blob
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

    try {
      const res = await fetch(url.toString(), { method, headers, body });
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

      // business-ошибка: канал жив
      this.lastLatencyMs = latency;
      const text = await res.text().catch(() => "");
      const err = new Error(
        `HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`
      );
      (err as any).status = res.status;
      throw err;
    } catch (e: any) {
      // сетевой/низкоуровневый кейс
      if (e instanceof ChannelUnavailableError) throw e;
      this.state = "unavailable";
      this.lastFailAt = Date.now();
      this.lastLatencyMs = Date.now() - started;
      throw httpErrorFromNetwork(e); // ChannelUnavailableError
    }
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
        if (settled) return;
        settled = true;
        this.state = "idle";
        this.lastOkAt = Date.now();
        this.lastLatencyMs = Date.now() - started;
        cleanup();
        resolve();
      };

      ws.onerror = (event) => {
        // onerror в браузере малоинформативен, считаем как транспорт при коннекте
        if (settled) return;
        settled = true;
        this.state = "unavailable";
        this.lastFailAt = Date.now();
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
        if (settled) return;
        const byUs = this.closedByUs;
        this.closedByUs = false; // сбрасываем флаг на всякий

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

  async request<T = unknown>(_path: string, _init: ReqInit = {}): Promise<T> {
    // v0: WS не умеет разовые запросы — только стримы.
    // Сигнализируем менеджеру, что операция не поддерживается,
    // но канал при этом не "упал".
    throw new ChannelUnavailableError("WS request is not supported", {
      code: "UNSUPPORTED_OPERATION",
    });
  }
}

// Мини-JSON-RPC по сокету: отправляем {type:'request', id, method, path, query, headers, body}, ждём {type:'response', id, ok, status, data|error, code?}.

// // в WsChannel
// private nextReqId = 1;
// private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void; timer?: any }>();
// private runtimeHandlersInstalled = false;

// private installRuntimeHandlers(ws: WebSocket) {
//   if (this.runtimeHandlersInstalled) return;
//   this.runtimeHandlersInstalled = true;

//   ws.addEventListener('message', (evt) => {
//     let msg: any;
//     try { msg = typeof evt.data === 'string' ? JSON.parse(evt.data) : evt.data; }
//     catch { return; }

//     if (!msg || msg.type !== 'response' || typeof msg.id !== 'number') return;
//     const entry = this.pending.get(msg.id);
//     if (!entry) return;
//     this.pending.delete(msg.id);
//     if (entry.timer) clearTimeout(entry.timer);

//     if (msg.ok) {
//       entry.resolve(msg.data);
//     } else {
//       entry.reject(new ChannelUnavailableError(msg.error?.message ?? 'WS response error', {
//         status: typeof msg.status === 'number' ? msg.status : undefined,
//         code: typeof msg.code === 'string' ? msg.code : (typeof msg.status === 'number' ? `HTTP_${msg.status}` : 'WS_RESPONSE_ERROR'),
//         cause: msg,
//       }));
//     }
//   });

//   // если сокет упал — реджектим все незавершённые запросы
//   ws.addEventListener('close', () => {
//     for (const [id, entry] of this.pending) {
//       if (entry.timer) clearTimeout(entry.timer);
//       entry.reject(new ChannelUnavailableError('WebSocket closed', { code: 'WS_CLOSED' }));
//       this.pending.delete(id);
//     }
//     this.runtimeHandlersInstalled = false;
//   });
// }

// async request<T = unknown>(path: string, init: ReqInit = {}): Promise<T> {
//   // гарантируем открытое соединение
//   await this.connect();
//   const ws = this.socket!;
//   this.installRuntimeHandlers(ws);

//   const id = this.nextReqId++;
//   const payload = {
//     type: 'request',
//     id,
//     method: init.method ?? 'GET',
//     path,
//     query: init.query ?? null,
//     headers: init.headers ?? null,
//     body: init.body ?? null,
//   };

//   // (опц.) таймаут RPC — по умолчанию можно не ставить или задать, напр. 10s
//   const timeoutMs = undefined as number | undefined; // поставь число, если нужно

//   return await new Promise<T>((resolve, reject) => {
//     const timer = timeoutMs
//       ? setTimeout(() => {
//           this.pending.delete(id);
//           reject(new ChannelUnavailableError('Timeout', { code: 'TIMEOUT' }));
//         }, timeoutMs)
//       : undefined;

//     this.pending.set(id, { resolve, reject, timer });

//     try {
//       ws.send(JSON.stringify(payload));
//     } catch (e) {
//       if (timer) clearTimeout(timer);
//       this.pending.delete(id);
//       reject(ChannelUnavailableError.fromNetwork(e));
//     }
//   });
// }
