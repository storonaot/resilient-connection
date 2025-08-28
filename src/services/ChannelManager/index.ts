import { Nullable } from "@/arch/services/types";
import { Channel, ChannelID, ChannelKind, ChannelState } from "../Channels";
import { EventEmitter } from "../EventEmitter";

export type ChannelSnapshotItem = {
  id: ChannelID;
  state: ChannelState;
  kind?: ChannelKind;
  lastOkAt?: number;
  lastFailAt?: number;
  lastLatencyMs?: number;
};

export type ChannelsSnapshot = {
  timestamp: number;
  active: Nullable<Channel>;
  items: ChannelSnapshotItem[];
};

type ManagerEvents = {
  "channels:snapshot": ChannelsSnapshot;
};

export class ChannelManager extends EventEmitter<ManagerEvents> {
  private channels: ReadonlyArray<Channel> = [];
  private byId = new Map<ChannelID, Channel>();
  private activeId: Nullable<ChannelID> = null;

  constructor(channels: Channel[]) {
    super();
    if (!Array.isArray(channels) || channels.length === 0) {
      throw new Error("[ChannelManager]: channels must be a non-empty array");
    }

    this.channels = channels.slice();
    Object.freeze(this.channels);

    // валидация: уникальные id
    const seen = new Set<ChannelID>();
    for (const channel of channels) {
      const ID: ChannelID = channel.id;
      if (seen.has(ID)) throw new Error(`Duplicate channel id: ${String(ID)}`);
      seen.add(ID);
      this.byId.set(ID, channel);
    }

    this.activeId = null;
    queueMicrotask(() => this.emitSnapshot());
  }

  emitSnapshot(): void {
    this.emit("channels:snapshot", this.buildSnapshot());
  }

  private buildSnapshot(): ChannelsSnapshot {
    const items = this.channels.map((channel) => {
      Object.freeze(channel);

      return {
        id: channel.id,
        state: channel.state,
        kind: channel.kind,
        lastOkAt: channel.lastOkAt,
        lastFailAt: channel.lastFailAt,
        lastLatencyMs: channel.lastLatencyMs,
      };
    });

    return {
      timestamp: Date.now(),
      active: this.byId.get(this.activeId!) ?? null,
      items,
    };
  }
}
