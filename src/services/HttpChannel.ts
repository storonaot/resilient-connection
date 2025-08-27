import { Channel } from "./Channel";
import { customLogger } from "./custom-logger";
import { ChannelOptions } from "./types";

export class HttpChannel extends Channel {
  constructor(options: Omit<ChannelOptions, "type">) {
    super({ ...options, type: "http" });
  }

  async connect(): Promise<void> {
    const url = this.getUrl();
    const ID = this.getId();

    customLogger.info(`[HttpChannel:${ID}] Trying to connect to ${url}`);

    try {
      const response = await fetch(url, { method: "HEAD" });

      if (response.ok) {
        this.setState("connected");

        customLogger.info(
          `[HttpChannel:${this.getId()}] Connected successfully`
        );
      } else {
        this.setState("unavailable");

        customLogger.warn(
          `[HttpChannel:${ID}] Responded with status ${response.status}, marked unavailable`
        );

        throw new Error(
          `HTTP channel responded with status: ${response.status}`
        );
      }
    } catch (error) {
      this.setState("unavailable");

      const errorMsg = (error as Error).message;

      customLogger.error(`[HttpChannel:${ID}] Failed to connect: ${errorMsg}`);
      throw new Error(`Failed to connect HTTP channel: ${errorMsg}`);
    }
  }
}
