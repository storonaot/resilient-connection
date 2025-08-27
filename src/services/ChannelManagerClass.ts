import { Channel } from "./Channel";
import { ChannelID, Nullable } from "./types";

export class ChannelManager {
  private channels = new Map<ChannelID, Channel>();
  private idleQueue: ChannelID[] = []; // кандидаты по приоритету
  private unavailableQueue: ChannelID[] = []; // упавшие
  private activeId: Nullable<ChannelID> = null;
  private isInitialized = false;

  constructor(channels: Channel[]) {
    if (channels.length === 0) {
      throw new Error("ChannelManager requires at least one channel");
    }

    channels
      .sort((a, b) => a.getPriority() - b.getPriority())
      .forEach((ch) => {
        const id = ch.getId();
        this.channels.set(id, ch);
        this.idleQueue.push(id);
      });
  }

  async init(): Promise<void> {
    if (this.isInitialized) {
      throw new Error("ChannelManager is already initialized");
    }

    while (this.idleQueue.length > 0) {
      const candidateID = this.idleQueue.shift()!; // снимаем кандидата из головы
      const candidate = this.channels.get(candidateID)!;

      try {
        await candidate.connect();
        this.activeId = candidateID;
        this.isInitialized = true;
        return;
      } catch {
        if (!this.unavailableQueue.includes(candidateID)) {
          this.unavailableQueue.push(candidateID);
        }
      }
    }

    // не нашли ни одного рабочего; оставляем isInitialized = false
    throw new Error("No available channels to connect");
  }
}
