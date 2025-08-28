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

type LogLevel = "info" | "warn" | "error";
type LogPhase = "probe" | "connected" | "fail" | "switch" | "end" | "misc";
export type ChannelLogEvent = {
  timeStamp: number;
  level: LogLevel;
  message: string;
  channelId?: ChannelID | null;
  channelKind?: ChannelKind;
  channelUrl?: string;
  phase?: LogPhase;
  details?: unknown;
};

type RequestPhase = "start" | "probing" | "connected" | "end";
type RequestEvent = { phase: RequestPhase; channelId: Nullable<ChannelID> };

type ManagerEvents = {
  "channels:snapshot": ChannelsSnapshot;
  "channels:request": RequestEvent;
  "channels:log": ChannelLogEvent;
};

type TryAcrossOptions = { skipId: Nullable<ChannelID> };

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

    const seen = new Set<ChannelID>();
    for (const ch of channels) {
      const ID: ChannelID = ch.id;
      if (seen.has(ID)) throw new Error(`Duplicate channel id: ${String(ID)}`);
      seen.add(ID);
      this.byId.set(ID, ch);
    }
  }

  async request<T>(path: ReqPath, init?: ReqInit): Promise<T> {
    const currentActive =
      this.activeId != null ? this.byId.get(this.activeId)! : null;

    this.emitRequest("start", this.activeId);
    this.log("info", `request start: ${String(path)}`, currentActive);

    try {
      // 1) активного нет — выбираем по приоритету и делаем запрос
      if (this.activeId == null) {
        return await this.tryAcrossChannels<T>(path, init, { skipId: null });
      }

      // 2) есть активный — пробуем его
      const active = this.byId.get(this.activeId)!;
      this.emitRequest("connected", active.id);
      this.log("info", "using active channel", active);

      try {
        const res = await active.request<T>(path, init);
        this.log("info", "request ok", active, {
          latencyMs: active.lastLatencyMs,
        });
        return res;
      } catch (error) {
        if (!isChannelUnavailableError(error)) {
          this.log("warn", "business error", active, error);
          throw error;
        }
        // транспортный сбой → фейловер
        this.log("warn", "transport fail on active → failover", active, error);
        await this.safeWsFailureDisconnect(active);
        this.activeId = null;
        this.emitSnapshot();

        // важно: пропускаем упавший канал в текущем запросе
        return await this.tryAcrossChannels<T>(path, init, {
          skipId: active.id,
        });
      }
    } finally {
      const after =
        this.activeId != null ? this.byId.get(this.activeId)! : null;
      this.emitRequest("end", this.activeId);
      this.log("info", "request end", after);
    }
  }

  private async tryAcrossChannels<T>(
    path: ReqPath,
    init?: ReqInit,
    options?: TryAcrossOptions
  ): Promise<T> {
    for (const ch of this.channels) {
      if (options?.skipId != null && options.skipId === ch.id) continue;

      this.emitRequest("probing", ch.id);
      this.log("info", "connect: probing…", ch, undefined, "probe");

      try {
        await ch.connect(); // активный здесь НЕ назначаем
        this.log("info", "connect: ok", ch, undefined, "connected");
      } catch (err) {
        await this.safeWsFailureDisconnect(ch);
        this.emitSnapshot();
        this.log("error", "connect: transport fail", ch, err, "fail");
        continue;
      }

      this.emitRequest("connected", ch.id);
      this.log("info", "request via channel", ch, { path }, "connected");

      try {
        const data = await ch.request<T>(path, init);
        this.activeId = ch.id;
        this.emitSnapshot();
        this.log("info", "request ok", ch, { latencyMs: ch.lastLatencyMs });
        return data;
      } catch (error) {
        if (!isChannelUnavailableError(error)) {
          this.activeId = ch.id;
          this.emitSnapshot();
          this.log("warn", "business error", ch, error, "fail");
          throw error;
        }
        await this.safeWsFailureDisconnect(ch);
        this.emitSnapshot();
        this.log("error", "request transport fail", ch, error, "fail");
        continue;
      }
    }
    this.log("error", "no channel available");
    throw new ChannelUnavailableError("NO_CHANNEL");
  }

  private async safeWsFailureDisconnect(ch: Channel): Promise<void> {
    if (ch.kind === "ws") {
      try {
        await ch.disconnect?.("failure");
        this.log("warn", "ws disconnect(failure)", ch, undefined, "switch");
      } catch (e) {
        this.log("warn", "ws disconnect(failure) threw", ch, e, "fail");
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

  private log(
    level: LogLevel,
    message: string,
    ch?: Nullable<Channel>,
    details?: unknown,
    phase?: LogPhase
  ) {
    this.emit("channels:log", {
      timeStamp: Date.now(),
      level,
      message,
      channelId: ch?.id ?? null,
      channelKind: ch?.kind,
      channelUrl: ch?.url,
      phase: phase ?? "misc",
      details,
    });
  }

  private buildSnapshot(): ChannelsSnapshot {
    const items = this.channels.map((ch) => ({
      id: ch.id,
      state: ch.state,
      kind: ch.kind,
      lastOkAt: ch.lastOkAt,
      lastFailAt: ch.lastFailAt,
      lastLatencyMs: ch.lastLatencyMs,
    }));

    return {
      timestamp: Date.now(),
      active: this.activeId != null ? this.byId.get(this.activeId)! : null,
      items,
    };
  }
}
