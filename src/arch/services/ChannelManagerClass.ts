import { Channel } from "./Channel";
import {
  ChannelUnavailableError,
  ErrorReason,
} from "./ChannelUnavailableError";
import { EventEmitter } from "./EventEmitter";
import { ChannelID, Nullable } from "./types";

type ManagerEvents = {
  connecting: { id: ChannelID };
  activeChanged: { id: ChannelID; prev: Nullable<ChannelID> };
  channelUnavailable: { id: ChannelID; reason: ErrorReason };
  initFailed: { message: string };
};

export class ChannelManager {
  private emitter = new EventEmitter();
  private channelsMap = new Map<ChannelID, Channel>();
  private idleQueue: ChannelID[] = []; // кандидаты по приоритету
  private unavailableQueue: ChannelID[] = []; // упавшие
  private activeId: Nullable<ChannelID> = null;
  private isInitialized = false;

  constructor(channels: Channel[]) {
    if (channels.length === 0) {
      throw new Error("ChannelManager requires at least one channel");
    }

    channels
      .sort((a, b) => a.getPriority() - b.getPriority()) // меньше = выше приоритет
      .forEach((chanel) => {
        const chanelID = chanel.getId();
        if (this.channelsMap.has(chanelID)) {
          throw new Error(`Duplicate channel id: ${chanelID}`);
        }
        this.channelsMap.set(chanelID, chanel);
        this.idleQueue.push(chanelID);
      });
  }

  async init(): Promise<void> {
    if (this.isInitialized) {
      throw new Error("ChannelManager is already initialized");
    }

    while (this.idleQueue.length > 0) {
      const candidateID = this.idleQueue.shift()!; // снимаем кандидата из головы
      const candidate = this.channelsMap.get(candidateID)!;

      this.emit("connecting", { id: candidateID });

      try {
        await candidate.connect();
        const prev = this.activeId;
        this.activeId = candidateID;
        this.isInitialized = true;
        this.emit("activeChanged", { id: candidateID, prev });
        return;
      } catch (error) {
        const reason: ErrorReason =
          error instanceof ChannelUnavailableError
            ? error.reason
            : "HEALTHCHECK";

        if (!this.unavailableQueue.includes(candidateID)) {
          this.unavailableQueue.push(candidateID);
        }
        this.emit("channelUnavailable", {
          id: candidateID,
          reason,
        });
      }
    }

    this.emit("initFailed", { message: "No available channels to connect" });
    throw new Error("No available channels to connect");
  }

  on<K extends keyof ManagerEvents>(
    event: K,
    handler: (p: ManagerEvents[K]) => void
  ) {
    this.emitter.on(String(event), handler as (p: unknown) => void);
    return () => this.off(event, handler);
  }

  off<K extends keyof ManagerEvents>(
    event: K,
    handler: (p: ManagerEvents[K]) => void
  ) {
    this.emitter.off(String(event), handler as (p: unknown) => void);
  }

  private emit<K extends keyof ManagerEvents>(
    event: K,
    payload: ManagerEvents[K]
  ) {
    this.emitter.emit(String(event), payload as unknown);
  }
}
