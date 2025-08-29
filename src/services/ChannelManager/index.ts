import {
  Channel,
  ChannelID,
  ChannelKind,
  ChannelState,
  ReqInit,
  ReqPath,
  TransportSignal,
} from "../Channels";
import { EventEmitter } from "../EventEmitter";
import {
  ChannelUnavailableError,
  isChannelUnavailableError,
} from "../Channels/errors";
import { Nullable } from "@/utility-types";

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
type HealthPhase = "check" | "ok" | "fail";
type HealthEvent = { phase: HealthPhase; channelId: ChannelID };

type NetworkEvent = { status: "offline" | "online"; timestamp: number };

type ManagerEvents = {
  "channels:snapshot": ChannelsSnapshot;
  "channels:request": RequestEvent;
  "channels:log": ChannelLogEvent;
  "channels:health": HealthEvent;
  "channels:network": NetworkEvent;
};

export class ChannelManager extends EventEmitter<ManagerEvents> {
  private channels: ReadonlyArray<Channel> = [];
  private byId = new Map<ChannelID, Channel>();
  private activeId: Nullable<ChannelID> = null;

  // лок на выбор активного (общий промис для всех параллельных запросов)
  private selecting: Nullable<Promise<void>> = null;

  // реанимация упавших
  private recheckTimers = new Map<ChannelID, ReturnType<typeof setTimeout>>();
  private recheckDelays = new Map<ChannelID, number>();
  private readonly recheckCfg = { initialMs: 5000, factor: 2, maxMs: 60000 };
  private readonly failoverCfg = {
    cooldownMs: 15000,
    maxProbes: 3,
    preferNextAfterFailure: true, // ← начинаем с «следующего после упавшего»
  };
  private cooldownUntil = new Map<ChannelID, number>();

  // офлайн
  private offline = false;
  private netListenersAttached = false;

  // приоритеты
  private activeRequests = 0;
  private deferredInFlight = 0;
  private pendingPreemptTo: Nullable<ChannelID> = null;
  private preferHigherPriority = true;

  constructor(channels: Channel[]) {
    super();
    if (!Array.isArray(channels) || channels.length === 0) {
      throw new Error("[ChannelManager]: channels must be a non-empty array");
    }

    this.channels = channels.slice();
    Object.freeze(this.channels);

    const seen = new Set<ChannelID>();
    for (const channel of channels) {
      const ID: ChannelID = channel.id;
      if (seen.has(ID)) throw new Error(`Duplicate channel id: ${String(ID)}`);
      seen.add(ID);
      this.byId.set(ID, channel);

      // TODO: обязательно исправить, так делать нельзя!
      // привязываем сигналы для ws если ушли в онлайн
      if (channel.kind === "ws") {
        (channel as any).onTransportSignal = (sig: TransportSignal) => {
          this.handleWsTransportSignal(sig);
        };
      }
    }

    if (typeof navigator !== "undefined" && "onLine" in navigator) {
      this.offline = !navigator.onLine;
    }

    if (typeof window !== "undefined" && !this.netListenersAttached) {
      window.addEventListener("offline", this.onOffline, { passive: true });
      window.addEventListener("online", this.onOnline, { passive: true });
      this.netListenersAttached = true;
    }

    // если стартуем уже оффлайн — сразу оформить состояние
    if (this.offline) this.goOffline();
  }

  async request<T>(path: ReqPath, init?: ReqInit): Promise<T> {
    if (this.offline) {
      this.log("warn", "request while OFFLINE");
      throw new ChannelUnavailableError("OFFLINE", { code: "OFFLINE" });
    }

    // приоритеты
    const policy = init?.switchPolicy ?? "immediate";
    const isDeferred = policy === "deferred";
    this.activeRequests++;
    if (isDeferred) this.deferredInFlight++;

    const currentActive =
      this.activeId != null ? this.byId.get(this.activeId)! : null;
    this.emitRequest("start", this.activeId);
    this.log("info", `request start: ${String(path)}`, currentActive);

    try {
      // 1) активного нет — единый путь через failoverAndRequest (под локом)
      if (this.activeId == null) {
        return await this.failoverAndRequest<T>(path, init, /* skipId */ null);
      }

      // 2) есть активный — пробуем без лока (не блокируем быстрые кейсы)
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
        // транспортная ошибка активного → снимаем и уходим в общий путь под локом
        this.log("warn", "transport fail on active → failover", active, error);
        await this.safeWsFailureDisconnect(active);
        this.activeId = null;
        this.cooldownUntil.set(
          active.id,
          Date.now() + this.failoverCfg.cooldownMs
        );
        this.emitSnapshot();
        this.scheduleRecheck(active);

        return await this.failoverAndRequest<T>(
          path,
          init,
          active.id /* skipId */
        );
      }
    } finally {
      // снимаем счётчики и пытаемся выполнить отложенный свитч
      if (isDeferred) {
        this.deferredInFlight = Math.max(0, this.deferredInFlight - 1);
      }
      this.activeRequests = Math.max(0, this.activeRequests - 1);

      const after =
        this.activeId != null ? this.byId.get(this.activeId)! : null;
      this.emitRequest("end", this.activeId);
      this.log("info", "request end", after);

      // окно освободилось? — пора выполнить отложенный preemption
      await this.maybeRunPendingPreemption();
    }
  }

  private async failoverAndRequest<T>(
    path: ReqPath,
    init: ReqInit | undefined,
    skipId: Nullable<ChannelID>
  ): Promise<T> {
    return this.withSelectionLock<T>(async () => {
      // после ожидания лока вдруг активный уже появился (или сменился)
      if (
        this.activeId != null &&
        (skipId == null || this.activeId !== skipId)
      ) {
        const activeNow = this.byId.get(this.activeId)!;
        this.emitRequest("connected", activeNow.id);
        this.log("info", "using active channel (after wait)", activeNow);
        try {
          const res = await activeNow.request<T>(path, init);
          this.log("info", "request ok", activeNow, {
            latencyMs: activeNow.lastLatencyMs,
          });
          return res;
        } catch (error) {
          if (!isChannelUnavailableError(error)) {
            this.log("warn", "business error (after wait)", activeNow, error);
            throw error;
          }
          // транспортный — снимем активный и пойдём перебирать
          this.log(
            "warn",
            "transport fail on active (under lock)",
            activeNow,
            error
          );
          await this.safeWsFailureDisconnect(activeNow);
          this.activeId = null;
          this.emitSnapshot();
          skipId = activeNow.id;
        }
      }

      // перебор каналов до успеха (пропуская skipId)
      return await this.tryAcrossChannels<T>(path, init, skipId ?? null);
    });
  }

  private async tryAcrossChannels<T>(
    path: ReqPath,
    init?: ReqInit,
    skipId?: Nullable<ChannelID>
  ): Promise<T> {
    let probes = 0;
    for (const channel of this.channelOrder(skipId)) {
      if (skipId != null && channel.id === skipId) continue;
      if (this.isCoolingDown(channel.id)) {
        this.log("info", "skip due to cooldown", channel);
        continue;
      }
      if (++probes > this.failoverCfg.maxProbes) break;

      this.emitRequest("probing", channel.id);
      this.log("info", "connect: probing…", channel, undefined, "probe");

      try {
        await channel.connect();
        this.log("info", "connect: ok", channel, undefined, "connected");
      } catch (err) {
        await this.safeWsFailureDisconnect(channel);
        this.emitSnapshot();
        this.log("error", "connect: transport fail", channel, err, "fail");
        this.scheduleRecheck(channel);
        this.cooldownUntil.set(
          channel.id,
          Date.now() + this.failoverCfg.cooldownMs
        );
        continue;
      }

      this.emitRequest("connected", channel.id);
      this.log("info", "request via channel", channel, { path }, "connected");

      try {
        const data = await channel.request<T>(path, init);
        this.activeId = channel.id;
        this.emitSnapshot();
        this.log("info", "request ok", channel, {
          latencyMs: channel.lastLatencyMs,
        });
        return data;
      } catch (error) {
        if (!isChannelUnavailableError(error)) {
          this.activeId = channel.id;
          this.emitSnapshot();
          this.log("warn", "business error", channel, error, "fail");
          throw error;
        }
        await this.safeWsFailureDisconnect(channel);
        this.emitSnapshot();
        this.log("error", "request transport fail", channel, error, "fail");
        this.scheduleRecheck(channel);
        this.cooldownUntil.set(
          channel.id,
          Date.now() + this.failoverCfg.cooldownMs
        );
        continue;
      }
    }

    this.log("error", "no channel available");
    throw new ChannelUnavailableError("NO_CHANNEL");
  }

  private async pickActive(skipId: Nullable<ChannelID>): Promise<void> {
    let probes = 0;
    for (const channel of this.channelOrder(skipId)) {
      if (skipId != null && channel.id === skipId) continue;
      if (this.isCoolingDown(channel.id)) {
        this.log("info", "skip due to cooldown", channel);
        continue;
      }
      if (++probes > this.failoverCfg.maxProbes) break;

      this.emitRequest("probing", channel.id);
      this.log("info", "connect: probing…", channel, undefined, "probe");

      try {
        await channel.connect();
        this.log("info", "connect: ok", channel, undefined, "connected");
      } catch (err) {
        await this.safeWsFailureDisconnect(channel);
        this.emitSnapshot();
        this.log("error", "connect: transport fail", channel, err, "fail");
        this.scheduleRecheck(channel);
        this.cooldownUntil.set(
          channel.id,
          Date.now() + this.failoverCfg.cooldownMs
        );
        continue;
      }

      // назначаем активный
      this.activeId = channel.id;
      this.emitSnapshot();
      this.emitRequest("connected", channel.id);
      this.log("info", "active set", channel, undefined, "connected");
      return;
    }

    this.log("error", "no channel available");
    throw new ChannelUnavailableError("NO_CHANNEL");
  }

  private async safeWsFailureDisconnect(channel: Channel): Promise<void> {
    await this.safeWsDisconnect(channel, "failure");
  }

  private async safeWsDisconnect(
    channel: Channel,
    reason: "failure" | "switch" = "switch"
  ): Promise<void> {
    if (channel.kind !== "ws") return;
    try {
      await channel.disconnect?.(reason);
      this.log(
        "warn",
        `ws disconnect(${reason})`,
        channel,
        undefined,
        reason === "failure" ? "switch" : "connected"
      );
    } catch (e) {
      this.log("warn", `ws disconnect(${reason}) threw`, channel, e, "fail");
    }
  }

  // буфер - пока один запрос делает перебор каналов, остальные ждут
  private async withSelectionLock<T>(callback: () => Promise<T>): Promise<T> {
    if (this.selecting) {
      await this.selecting; // уже кто-то выбирает — дождёмся
      return await callback(); // после выбора просто выполняем свою логику
    }
    let resolveLock!: () => void;
    this.selecting = new Promise<void>((r) => (resolveLock = r));
    try {
      return await callback(); // мы — «владельцы» лока
    } finally {
      resolveLock(); // снять лок
      this.selecting = null;
    }
  }

  private scheduleRecheck(channel: Channel, immediate = false): void {
    if (this.offline) return;
    if (this.recheckTimers.has(channel.id)) return;
    const prev =
      this.recheckDelays.get(channel.id) ?? this.recheckCfg.initialMs;
    const base = immediate ? 0 : prev;
    const delay = Math.max(0, Math.min(this.recheckCfg.maxMs, base));
    this.log("info", `health: schedule in ${delay}ms`, channel);
    const t = setTimeout(() => this.attemptRecheck(channel.id), delay);
    this.recheckTimers.set(channel.id, t);
  }

  private async attemptRecheck(channelId: ChannelID): Promise<void> {
    this.recheckTimers.delete(channelId);
    const channel = this.byId.get(channelId);
    if (!channel) return;

    // если канал уже активен — перепроверка не нужна
    if (this.activeId === channelId) {
      this.clearRecheck(channelId);
      return;
    }

    this.emit("channels:health", { phase: "check", channelId });
    this.log("info", "health: probing…", channel, undefined, "probe");

    if (this.offline) return;

    try {
      await channel.connect(); // канал сам обновит свои метрики/состояние
      this.emitSnapshot();
      this.emit("channels:health", { phase: "ok", channelId });
      this.log("info", "health: ok", channel, undefined, "connected");

      //  если этот канал приоритетнее активного, готовим preemption
      if (
        this.preferHigherPriority &&
        this.activeId &&
        this.isHigherPriority(channelId, this.activeId)
      ) {
        if (this.activeRequests === 0 && this.deferredInFlight === 0) {
          // ⚠️ ВАЖНО: дождаться переключения, чтобы сразу обновился activeId
          try {
            await this.preemptTo(channelId);
          } catch (e) {
            this.log("warn", "preempt now failed", channel, e, "fail");
          }
        } else {
          this.pendingPreemptTo = channelId;
          this.log("info", "preempt: deferred (busy/critical)", channel);
        }
      }

      // успех — сброс бэкоффа
      this.recheckDelays.delete(channelId);
      this.clearRecheck(channelId);
    } catch (err) {
      const prev =
        this.recheckDelays.get(channelId) ?? this.recheckCfg.initialMs;
      const next = Math.min(
        this.recheckCfg.maxMs,
        prev * this.recheckCfg.factor
      );
      this.recheckDelays.set(channelId, next);

      this.emit("channels:health", { phase: "fail", channelId });
      this.log(
        "warn",
        `health: fail → retry in ${next}ms`,
        channel,
        err,
        "fail"
      );

      this.scheduleRecheck(channel); // перепланировать
    }
  }

  private clearRecheck(channelId: ChannelID): void {
    const t = this.recheckTimers.get(channelId);
    if (t) clearTimeout(t);
    this.recheckTimers.delete(channelId);
    this.recheckDelays.delete(channelId);
  }

  public recheckAllUnavailableNow(): void {
    for (const it of this.channels) {
      if (it.state === "unavailable") {
        this.clearRecheck(it.id);
        this.scheduleRecheck(it, /* immediate */ true);
      }
    }
  }

  private isCoolingDown(id: ChannelID): boolean {
    const until = this.cooldownUntil.get(id);
    return until != null && Date.now() < until;
  }

  private getPriority(id: ChannelID): number {
    return this.channels.findIndex((c) => c.id === id);
  }

  private isHigherPriority(a: ChannelID, b: ChannelID): boolean {
    const ia = this.getPriority(a);
    const ib = this.getPriority(b);
    return ia >= 0 && ib >= 0 && ia < ib;
  }

  // [ADDED SIMPLE] — выполнить отложенный preemption, если окно свободно
  private async maybeRunPendingPreemption(): Promise<void> {
    if (!this.pendingPreemptTo) return;
    if (this.activeRequests > 0 || this.deferredInFlight > 0) return;
    const target = this.pendingPreemptTo;
    this.pendingPreemptTo = null;
    try {
      await this.preemptTo(target); // ← ждём свитч
    } catch (e) {
      const ch = this.byId.get(target);
      this.log("warn", "preempt switch failed", ch ?? null, e, "fail");
    }
  }

  // простое переключение на целевой канал (под локом выбора)
  private async preemptTo(targetId: ChannelID): Promise<void> {
    await this.withSelectionLock(async () => {
      if (this.offline) return;

      const target = this.byId.get(targetId);
      if (!target) return;

      if (this.activeId === targetId) return;

      // NEW: повторная проверка под локом — не переключаемся, если идёт запрос
      if (this.activeRequests > 0 || this.deferredInFlight > 0) {
        this.pendingPreemptTo = targetId;
        this.log(
          "info",
          "preempt: deferred (busy/critical, under lock)",
          target
        );
        return;
      }

      // убедимся, что таргет жив
      try {
        await target.connect();
      } catch (err) {
        this.log("warn", "preempt target connect failed", target, err, "fail");
        return;
      }

      // мягко отключим WS у текущего и переключимся
      const prev = this.activeId != null ? this.byId.get(this.activeId)! : null;
      if (prev && prev.kind === "ws") {
        await this.safeWsFailureDisconnect(prev);
      }

      this.activeId = target.id;
      this.pendingPreemptTo = null;
      this.emitSnapshot();
      this.log(
        "info",
        "preempt: switched to higher priority",
        target,
        undefined,
        "switch"
      );
    });
  }

  public async forceFail(channelId: ChannelID): Promise<void> {
    const ch = this.byId.get(channelId);
    if (!ch) return;

    this.log("warn", "force fail invoked", ch, undefined, "fail");

    // 1) «уронить» сам канал
    try {
      await ch.disconnect?.("failure");
    } catch (e) {
      this.log("warn", "force fail disconnect threw", ch, e, "fail");
    }

    const wasActive = this.activeId === channelId;
    if (wasActive) {
      this.activeId = null; // активного больше нет
      this.emitSnapshot();
    }

    // 2) поставить на перепроверку (реаниматор)
    this.scheduleRecheck(ch, /* immediate */ true);

    // 3) если уронили активный — СРАЗУ найти замену (по приоритету)
    if (wasActive) {
      await this.withSelectionLock(async () => {
        if (this.activeId != null) return; // параллельно уже нашли активный
        try {
          await this.pickActive(channelId); // пропускаем упавший
          this.log(
            "info",
            "force fail: switched to next available",
            this.byId.get(this.activeId!)!,
            undefined,
            "switch"
          );
        } catch (e) {
          // каналов нет — оставляем activeId = null, UI покажет ошибку при следующем запросе
          this.log("warn", "force fail: no replacement channel", ch, e, "fail");
        }
      });
    }
  }

  private channelOrder(
    startAfter?: Nullable<ChannelID>
  ): ReadonlyArray<Channel> {
    if (!this.failoverCfg.preferNextAfterFailure || startAfter == null)
      return this.channels;
    const idx = this.channels.findIndex((c) => c.id === startAfter);
    if (idx < 0) return this.channels;
    // начинаем с «следующего» и обходим по кругу
    return [
      ...this.channels.slice(idx + 1),
      ...this.channels.slice(0, idx + 1),
    ];
  }

  private async goOffline(): Promise<void> {
    if (this.offline) {
      // уже оффлайн, но если вызвали повторно — просто синхронизируем состояние
    } else {
      this.offline = true;
    }

    const now = Date.now();

    // стоп реаниматора (если он у тебя уже добавлен)
    if (this.recheckTimers) {
      for (const t of this.recheckTimers.values()) clearTimeout(t);
      this.recheckTimers.clear?.();
      this.recheckDelays.clear?.();
    }

    // снять активный и закрыть WS (HTTP просто пометим)
    if (this.activeId != null) {
      const active = this.byId.get(this.activeId)!;
      try {
        await this.safeWsFailureDisconnect(active);
      } catch {}
      this.activeId = null;
    }

    // пометить все каналы как недоступные (визуально понятно «мы оффлайн»)
    for (const ch of this.channels) {
      (ch as any).state = "unavailable";
      (ch as any).lastFailAt = now;
    }

    // уведомления
    this.emit("channels:network", { status: "offline", timestamp: now });
    this.emitSnapshot();
    this.log("warn", "network: offline");
  }

  private async goOnline(): Promise<void> {
    if (!this.offline) return;
    this.offline = false;

    const now = Date.now();
    this.emit("channels:network", { status: "online", timestamp: now });
    this.log("info", "network: online");

    // мгновенная перепроверка недоступных
    this.recheckAllUnavailableNow?.();

    // попытаться сразу выбрать активный (по приоритету)
    await this.withSelectionLock(async () => {
      if (this.activeId != null) return;
      try {
        await this.pickActive(null); // у тебя этот метод уже есть
      } catch {
        // нет доступных — ок, первый же request() пойдёт через перебор
      }
    });
  }

  private onOffline = () => this.goOffline();
  private onOnline = () => this.goOnline();

  private async handleWsTransportSignal(sig: {
    type: "network-up" | "network-down";
    code?: number;
    wasClean?: boolean;
  }): Promise<void> {
    if (sig.type === "network-down") {
      const isBrowserOffline =
        typeof navigator !== "undefined" &&
        "onLine" in navigator &&
        !navigator.onLine;
      const hardWsDown = sig.code === 1006; // только 1006 считаем потерей сети

      if (isBrowserOffline || hardWsDown) {
        await this.goOffline();
      } else {
        // не считаем это оффлайном — пусть обычный фейловер обработает
        this.log("info", `ws down code=${sig.code} (not offline)`);
      }
    } else {
      await this.goOnline();
    }
  }

  public emitSnapshot(): void {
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
    const items = this.channels.map((channel) => ({
      id: channel.id,
      state: channel.state,
      kind: channel.kind,
      lastOkAt: channel.lastOkAt,
      lastFailAt: channel.lastFailAt,
      lastLatencyMs: channel.lastLatencyMs,
    }));

    return {
      timestamp: Date.now(),
      active: this.activeId != null ? this.byId.get(this.activeId)! : null,
      items,
    };
  }
}
