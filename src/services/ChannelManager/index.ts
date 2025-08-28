import { Nullable } from "@/arch/services/types";
import {
  Channel,
  ChannelID,
  ChannelKind,
  ChannelState,
  ReqInit,
  ReqPath,
} from "../Channels";
import { EventEmitter } from "../EventEmitter";
import {
  ChannelUnavailableError,
  isChannelUnavailableError,
} from "../Channels/errors";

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
  "channels:request": RequestEvent;
};

type TryAcrossOptions = {
  skipId: Nullable<ChannelID>;
};

type RequestEvent = {
  phase: "start" | "probing" | "connected" | "end";
  channelId: Nullable<ChannelID>;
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
  }

  async request<T>(path: ReqPath, init?: ReqInit): Promise<T> {
    this.emitRequest("start", this.activeId);
    try {
      // 1) если активного нет — выбрать по приоритету и выполнить запрос
      if (this.activeId == null) {
        return await this.tryAcrossChannels<T>(path, init, { skipId: null });
      }

      // 2) есть активный — пробуем его
      const active = this.byId.get(this.activeId)!;
      this.emitRequest("connected", active.id);

      try {
        return await active.request(path, init);
      } catch (error) {
        if (!isChannelUnavailableError(error)) throw error;

        // транспортный сбой активного → для WS разрываем соединение, снимаем active и пробуем выбрать новый
        await this.safeWsFailureDisconnect(active);
        this.activeId = null;
        this.emitSnapshot();

        return await this.tryAcrossChannels<T>(path, init, {
          skipId: null,
          // setActiveOnSuccess: true, // найдём нового активного
        });
      }
    } finally {
      this.emitRequest("end", this.activeId);
    }
  }

  private async tryAcrossChannels<T>(
    path: ReqPath,
    init?: ReqInit,
    options?: TryAcrossOptions
  ): Promise<T> {
    for (const channel of this.channels) {
      if (options?.skipId != null && options?.skipId === channel.id) continue;

      this.emitRequest("probing", channel.id);

      try {
        await channel.connect();
        this.activeId = channel.id;
      } catch (err: any) {
        // подключиться не удалось — считаем как транспортный сбой и идём дальше
        await this.safeWsFailureDisconnect(channel);
        this.emitSnapshot();
        continue;
      }

      this.emitRequest("connected", channel.id);

      try {
        const data = await channel.request<T>(path, init);
        this.emitSnapshot();
        return data;
      } catch (error) {
        // 1) бизнес-ошибка — останавливаемся и отдаём её (активный канал:
        //    если setActiveOnSuccess=true — считаем его выбранным даже при бизнес-ошибке)
        if (!isChannelUnavailableError(error)) {
          this.activeId = channel.id;

          this.emitSnapshot();
          throw error;
        }

        // 2) транспортная ошибка — для WS сигнализируем failure, не назначаем активный и идём дальше
        await this.safeWsFailureDisconnect(channel);
        this.emitSnapshot();
        continue;
      }
    }
    throw new ChannelUnavailableError("NO_CHANNEL");
  }

  private async safeWsFailureDisconnect(currentActive: Channel): Promise<void> {
    if (currentActive.kind === "ws") {
      try {
        await currentActive.disconnect?.("failure");
      } catch {
        // игнорируем ошибки отключения
      }
    }
  }

  emitSnapshot(): void {
    this.emit("channels:snapshot", this.buildSnapshot());
  }

  private emitRequest(
    phase: RequestEvent["phase"],
    channelId: Nullable<ChannelID>
  ) {
    this.emit("channels:request", { phase, channelId });
  }

  private buildSnapshot(): ChannelsSnapshot {
    const items = this.channels.map((channel) => {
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
