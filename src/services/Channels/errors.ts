// errors.ts
export type TransportCode =
  | "NETWORK"
  | "TIMEOUT"
  | "CORS"
  | "DNS"
  | "TLS"
  | "RATE_LIMIT"
  | "SERVER_5XX"
  | "SERVER_4XX_408"
  | "GATEWAY_TIMEOUT"
  | "WS_CONNECT"
  | "WS_CLOSE"
  | "WS_PROTOCOL"
  | "OFFLINE";

export class ChannelUnavailableError extends Error {
  code?: TransportCode;
  status?: number;
  cause?: unknown;
  constructor(
    message: string,
    opts?: { code?: TransportCode; status?: number; cause?: unknown }
  ) {
    super(message);
    this.name = "ChannelUnavailableError";
    Object.assign(this, opts);
  }
}
export const isChannelUnavailableError = (
  e: unknown
): e is ChannelUnavailableError =>
  e instanceof Error && e.name === "ChannelUnavailableError";

// HTTP классификация
export function classifyHttpResponse(
  res: Response
): "ok" | "transport" | "business" {
  if (res.ok) return "ok";
  if (res.status === 429) return "transport";
  if (res.status === 408 || res.status === 504) return "transport";
  if (res.status >= 500) return "transport";
  return "business";
}

export function httpErrorFromResponse(res: Response): ChannelUnavailableError {
  if (res.status === 429)
    return new ChannelUnavailableError("RATE_LIMIT", {
      code: "RATE_LIMIT",
      status: res.status,
    });
  if (res.status === 408)
    return new ChannelUnavailableError("REQUEST_TIMEOUT", {
      code: "SERVER_4XX_408",
      status: res.status,
    });
  if (res.status === 504)
    return new ChannelUnavailableError("GATEWAY_TIMEOUT", {
      code: "GATEWAY_TIMEOUT",
      status: res.status,
    });
  if (res.status >= 500)
    return new ChannelUnavailableError("SERVER_5XX", {
      code: "SERVER_5XX",
      status: res.status,
    });
  // сюда лучше не попадать — бизнес-ошибка обрабатывается вне
  return new ChannelUnavailableError("HTTP_ERROR", { status: res.status });
}

// fetch/сетевые ошибки (браузер/Node)
export function httpErrorFromNetwork(
  e: any,
  { timedOut = false }: { timedOut?: boolean } = {}
): ChannelUnavailableError {
  if (timedOut || e?.name === "AbortError")
    return new ChannelUnavailableError("TIMEOUT", {
      code: "TIMEOUT",
      cause: e,
    });

  const msg = String(e?.message || "");
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(msg)) {
    // браузерное «сетевое» / CORS могут выглядеть одинаково — кодируем общим NETWORK
    return new ChannelUnavailableError("NETWORK", {
      code: "NETWORK",
      cause: e,
    });
  }
  if (/ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENOTFOUND|EAI_AGAIN/i.test(msg)) {
    return new ChannelUnavailableError("DNS", { code: "DNS", cause: e });
  }
  if (/TLS|certificate|SSL/i.test(msg)) {
    return new ChannelUnavailableError("TLS", { code: "TLS", cause: e });
  }
  return new ChannelUnavailableError("NETWORK", { code: "NETWORK", cause: e });
}

// WebSocket классификация
export function wsCloseToError(
  ev: { code?: number; reason?: string } | number
): ChannelUnavailableError | null {
  const code = typeof ev === "number" ? ev : ev.code ?? 1006;
  const reason = typeof ev === "number" ? "" : ev.reason ?? "";
  // транспортные
  if ([1001, 1002, 1006, 1011, 1012, 1013, 1015].includes(code)) {
    return new ChannelUnavailableError("WS_CLOSE", {
      code: "WS_CLOSE",
      cause: { code, reason },
    });
  }
  // бизнес/политика — пробрасывать как обычную ошибку (не ChannelUnavailableError)
  if ([1003, 1007, 1008].includes(code)) return null;
  // 1000 — норм
  if (code === 1000) return null;
  // дефолт — считаем транспортом
  return new ChannelUnavailableError("WS_CLOSE", {
    code: "WS_CLOSE",
    cause: { code, reason },
  });
}

// type ErrOptions = {
//   status?: number;
//   code?: string;
//   retriable?: boolean;
//   cause?: unknown;
// };

// export class ChannelUnavailableError extends Error {
//   name: "ChannelUnavailableError" = "ChannelUnavailableError";
//   status?: number;
//   code?: string;
//   //   retriable: boolean;
//   // cause поддерживается в современных рантаймах; оставляем как unknown
//   cause?: unknown;

//   constructor(message: string, opts?: ErrOptions) {
//     super(message);
//     this.status = opts?.status;
//     this.code = opts?.code;
//     // this.retriable = opts?.retriable ?? true;
//     this.cause = opts?.cause;

//     // // починка прототипа и стека
//     // Object.setPrototypeOf(this, new.target.prototype);
//     // Error.captureStackTrace?.(this, ChannelUnavailableError);
//   }

//   static fromResponse(response: Response) {
//     // const retriable = res.status >= 500 || res.status === 429;
//     return new ChannelUnavailableError(`HTTP ${response.status}`, {
//       status: response.status,
//       code: `HTTP_${response.status}`,
//       //   retriable,
//       cause: response,
//     });
//   }

//   static fromNetwork(error: unknown) {
//     return new ChannelUnavailableError("Network failure", {
//       code: "NETWORK",
//       //   retriable: true,
//       cause: error,
//     });
//   }
// }

// // полезный type guard
// export function isChannelUnavailableError(
//   error: unknown
// ): error is ChannelUnavailableError {
//   return error instanceof ChannelUnavailableError;
// }
