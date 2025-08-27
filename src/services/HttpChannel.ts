import { Channel } from "./Channel";
import { ChannelUnavailableError } from "./ChannelUnavailableError";
import { customLogger } from "./custom-logger";
import { toError } from "./helpers";
import { ChannelOptions } from "./types";

export class HttpChannel extends Channel {
  constructor(options: Omit<ChannelOptions, "type">) {
    super({ ...options, type: "http" });
  }

  async connect(): Promise<void> {
    const base = this.getUrl();
    const ID = this.getId();

    customLogger.info(`[HttpChannel:${ID}] connect -> ${base}`);

    try {
      const res = await fetch(base, { method: "HEAD", cache: "no-store" });

      if (res.ok) {
        this.setState("connected");
        customLogger.info(`[HttpChannel:${ID}] connected`);
        return;
      }

      // любой не-OK статус трактуем как недоступность
      this.setState("unavailable");
      customLogger.warn(
        `[HttpChannel:${ID}] health HTTP ${res.status} -> unavailable`
      );
      throw new ChannelUnavailableError(ID, "HEALTHCHECK");
    } catch (err) {
      const error = toError(err);

      this.setState("unavailable");
      customLogger.error(
        `[HttpChannel:${ID}] connect network error: ${error.message}`
      );

      // TODO:
      throw new ChannelUnavailableError(ID, "NETWORK");
    }
  }

  async request(path: string, options?: RequestInit): Promise<Response> {
    const ID = this.getId();
    const url = new URL(path, this.getUrl()).toString();

    customLogger.info(`[HttpChannel:${ID}] request -> ${url}`);

    try {
      const res = await fetch(url, options);

      if (res.ok) {
        customLogger.info(`[HttpChannel:${ID}] request ok`);
        return res;
      }

      // валим канал только на «транспортные» статусы
      if (res.status === 408 || res.status >= 500) {
        this.setState("unavailable");
        customLogger.warn(
          `[HttpChannel:${ID}] HTTP ${res.status} -> unavailable`
        );

        throw new ChannelUnavailableError(
          ID,
          res.status === 408 ? "STATUS_408" : "STATUS_5XX"
        );
      }

      // 4xx — канал жив, отдаём как есть
      customLogger.warn(
        `[HttpChannel:${ID}] HTTP ${res.status}, channel alive`
      );
      return res;
    } catch (err: unknown) {
      this.setState("unavailable");
      const error = toError(err);

      customLogger.error(`[HttpChannel:${ID}] network error: ${error.message}`);
      // TODO:
      throw new ChannelUnavailableError(ID, "NETWORK");
    }
  }
}
