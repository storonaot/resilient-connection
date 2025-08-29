import {
  Channel,
  ChannelID,
  ChannelKind,
  ReqInit,
  ReqPath,
} from "@/services/Channels";
import { ChannelUnavailableError } from "@/services/Channels/errors";

export type RequestOutcome<T = unknown> =
  | { kind: "ok"; data: T }
  | { kind: "business"; error?: any }
  | { kind: "transport"; error?: any };

type FakeOpts = {
  id: ChannelID;
  url: string;
  kind: ChannelKind;
  connectPlan?: ReadonlyArray<"ok" | "fail">;
  requestPlan?: ReadonlyArray<RequestOutcome>;
  initialState?: "idle" | "unavailable";
};

export class FakeChannel extends Channel {
  readonly kind: ChannelKind;

  // тестовая телеметрия
  connectCalls = 0;
  requestCalls = 0;
  disconnectCalls = 0;

  // простые сценарии поведения
  connectPlan: Array<"ok" | "fail">;
  requestPlan: Array<RequestOutcome>;

  // для имитации ws-сигналов в тестах, если kind === 'ws'
  public onTransportSignal?: (sig: {
    type: "network-up" | "network-down";
    code?: number;
    wasClean?: boolean;
  }) => void;

  constructor(opts: FakeOpts) {
    super({ id: opts.id, url: opts.url });
    this.kind = opts.kind;
    this.connectPlan = (opts.connectPlan ?? ["ok"]).slice();
    this.requestPlan = (
      opts.requestPlan ?? [{ kind: "ok", data: { ok: true } }]
    ).slice();
    if (opts.initialState) this.state = opts.initialState;

    this.connectPlan = [...(opts.connectPlan ?? ["ok"])];
    this.requestPlan = [
      ...(opts.requestPlan ?? [{ kind: "ok", data: { ok: true } }]),
    ];
  }

  async connect(): Promise<void> {
    this.connectCalls++;
    const step =
      this.connectPlan[
        Math.min(this.connectCalls - 1, this.connectPlan.length - 1)
      ];

    if (step === "ok") {
      this.state = "idle";
      this.lastOkAt = Date.now();
      this.lastLatencyMs = 1;
      if (this.kind === "ws") this.onTransportSignal?.({ type: "network-up" });
      return;
    }

    this.state = "unavailable";
    this.lastFailAt = Date.now();
    if (this.kind === "ws")
      this.onTransportSignal?.({
        type: "network-down",
        code: 1006,
        wasClean: false,
      });
    throw new ChannelUnavailableError("connect fail", { code: "NETWORK" });
  }

  async disconnect(_reason?: string): Promise<void> {
    this.disconnectCalls++;
    this.state = "idle";
  }

  async request<T = unknown>(_path: ReqPath, _init?: ReqInit): Promise<T> {
    this.requestCalls++;
    const step =
      this.requestPlan[
        Math.min(this.requestCalls - 1, this.requestPlan.length - 1)
      ];

    if (step.kind === "ok") {
      this.lastOkAt = Date.now();
      this.lastLatencyMs = 1;
      return step.data as T;
    }

    if (step.kind === "business") {
      const err = step.error ?? new Error("BUSINESS");
      throw err;
    }

    // transport
    this.state = "unavailable";
    this.lastFailAt = Date.now();
    throw new ChannelUnavailableError("transport", { code: "NETWORK" });
  }

  // Удобные хелперы для e2e сценариев ws-офлайна:
  emitDown(code = 1006) {
    if (this.kind === "ws")
      this.onTransportSignal?.({ type: "network-down", code, wasClean: false });
  }
  emitUp() {
    if (this.kind === "ws") this.onTransportSignal?.({ type: "network-up" });
  }
}
