import { Channel } from "./Channel";
import { customLogger } from "./custom-logger";
import { Nullable } from "./types";

export class ChannelManager {
  private isInitialized = false;

  private unavailableStack: Channel[] = [];
  private idleStack: Channel[] = [];
  private activeChannel: Nullable<Channel> = null;

  constructor(channels: Channel[]) {
    if (channels.length === 0) {
      throw new Error("ChannelManager requires at least one channel");
    }

    // сортируем по приоритету
    this.idleStack = channels.sort(
      (channelA, channelB) => channelB.getPriority() - channelA.getPriority()
    );
  }

  getChannels(): Channel[] {
    return this.activeChannel
      ? [this.activeChannel, ...this.idleStack, ...this.unavailableStack]
      : [...this.idleStack, ...this.unavailableStack];
  }

  async init() {
    if (this.isInitialized) {
      throw new Error("ChannelManager is already initialized");
    }

    this.isInitialized = true;

    while (this.idleStack.length > 0) {
      const candidate = this.idleStack.pop()!; // верхний по приоритету
      const candidateID = candidate.getId();

      try {
        await candidate.connect();
        this.activeChannel = candidate;
        customLogger.info(`[Manager] Active channel set: ${candidateID}`);
        return; // нашли рабочий — стоп
      } catch (error) {
        this.unavailableStack.push(candidate);
        customLogger.warn(
          `[Manager] Channel ${candidateID} failed, moved to failedStack`
        );
      }
    }

    throw new Error("No available channels to connect");
  }

  async request(path: string, options?: RequestInit): Promise<Response> {
    if (!this.activeChannel) {
      throw new Error("No active channel");
    }

    try {
      // пробуем выполнить запрос через активный канал
      return await this.activeChannel.request(path, options);
    } catch (err) {
      const failed = this.activeChannel;
      this.activeChannel = null;

      // канал уже внутри себя поставил state = "unavailable"
      this.unavailableStack.unshift(failed); // кладём в начало очереди реанимации
      customLogger.warn(
        `[Manager] Active channel ${failed.getId()} failed during request, moved to failedStack`
      );

      // пытаемся переключиться на новый и повторить запрос
      return await this.failover(path, options);
    }
  }

  private async failover(
    path: string,
    options?: RequestInit,
    lastError?: Error
  ): Promise<Response> {
    while (this.idleStack.length > 0) {
      const candidate = this.idleStack.pop()!;
      const id = candidate.getId();

      try {
        await candidate.connect();
        this.activeChannel = candidate;
        customLogger.info(`[Manager] Switched to channel ${id} (failover)`);
        return await candidate.request(path, options); // повторяем запрос на новом канале
      } catch (e) {
        // Кандидат сам пометил себя "unavailable" при неудаче
        this.unavailableStack.unshift(candidate);
        customLogger.warn(
          `[Manager] Candidate ${id} failed during failover → failedStack`
        );
        // продолжаем цикл — пробуем следующий из idle
      }
    }

    // На этом этапе idle пуст → ручной/плановый health-check займёмся позже
    customLogger.error(
      "[Manager] Failover exhausted: all idle channels failed"
    );
    throw lastError ?? new Error("All channels are unavailable");
  }
}
