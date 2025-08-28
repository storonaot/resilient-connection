type ErrOptions = {
  status?: number;
  code?: string;
  retriable?: boolean;
  cause?: unknown;
};

export class ChannelUnavailableError extends Error {
  name: "ChannelUnavailableError" = "ChannelUnavailableError";
  status?: number;
  code?: string;
  //   retriable: boolean;
  // cause поддерживается в современных рантаймах; оставляем как unknown
  cause?: unknown;

  constructor(message: string, opts?: ErrOptions) {
    super(message);
    this.status = opts?.status;
    this.code = opts?.code;
    // this.retriable = opts?.retriable ?? true;
    this.cause = opts?.cause;

    // // починка прототипа и стека
    // Object.setPrototypeOf(this, new.target.prototype);
    // Error.captureStackTrace?.(this, ChannelUnavailableError);
  }

  static fromResponse(response: Response) {
    // const retriable = res.status >= 500 || res.status === 429;
    return new ChannelUnavailableError(`HTTP ${response.status}`, {
      status: response.status,
      code: `HTTP_${response.status}`,
      //   retriable,
      cause: response,
    });
  }

  static fromNetwork(error: unknown) {
    return new ChannelUnavailableError("Network failure", {
      code: "NETWORK",
      //   retriable: true,
      cause: error,
    });
  }
}

// полезный type guard
export function isChannelUnavailableError(
  e: unknown
): e is ChannelUnavailableError {
  return e instanceof ChannelUnavailableError;
}
