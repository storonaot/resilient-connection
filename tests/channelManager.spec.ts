import { describe, it, expect, vi, beforeEach } from "vitest";
import { FakeChannel } from "./helpers/fakes";
import { ChannelManager } from "@/services/ChannelManager";

const ok = <T>(data: T) => [{ kind: "ok", data }] as const;

describe("ChannelManager", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-08-29T10:00:00Z"));
  });

  it("выбирает первый доступный канал и выполняет запрос", async () => {
    const a = new FakeChannel({
      id: "a",
      kind: "http",
      url: "https://a.test",
      connectPlan: ["ok"],
      requestPlan: ok({ a: 1 }),
    });
    const b = new FakeChannel({
      id: "b",
      kind: "http",
      url: "https://b.test",
      connectPlan: ["ok"],
      requestPlan: ok({ b: 1 }),
    });
    const m = new ChannelManager([a as any, b as any]);

    const res = await m.request<{ a: number }>("/x");
    expect(res.a).toBe(1);
    expect((m as any).activeId).toBe("a");
    expect(a.connectCalls).toBe(1);
    expect(a.requestCalls).toBe(1);
    expect(b.connectCalls).toBe(0);
  });

  it("фейловер: при транспортном фейле активного — ротация к следующему, с cooldown", async () => {
    const A = new FakeChannel({
      id: "A",
      kind: "http",
      url: "https://a",
      connectPlan: ["ok"],
      requestPlan: [{ kind: "transport" }],
    });
    const B = new FakeChannel({
      id: "B",
      kind: "http",
      url: "https://b",
      connectPlan: ["ok"],
      requestPlan: ok({ ok: true }),
    });
    const C = new FakeChannel({
      id: "C",
      kind: "http",
      url: "https://c",
      connectPlan: ["ok"],
      requestPlan: ok({ ok: true }),
    });

    const m = new ChannelManager([A as any, B as any, C as any]);

    await m.request<{ ok: boolean }>("/x").catch(() => undefined);
    expect((m as any).activeId).toBe("B");
    expect(B.requestCalls).toBe(1);

    const cd = (m as any).cooldownUntil.get("A");
    expect(typeof cd).toBe("number");
  });

  it("бизнес-ошибка не триггерит фейловер и активный сохраняется", async () => {
    const A = new FakeChannel({
      id: "A",
      kind: "http",
      url: "https://a",
      connectPlan: ["ok"],
      requestPlan: [{ kind: "business", error: new Error("BAD") }],
    });
    const B = new FakeChannel({
      id: "B",
      kind: "http",
      url: "https://b",
      connectPlan: ["ok"],
      requestPlan: ok({}),
    });

    const m = new ChannelManager([A as any, B as any]);

    await expect(m.request("/x")).rejects.toThrowError("BAD");
    expect((m as any).activeId).toBe("A");
    expect(B.connectCalls).toBe(0);
  });

  it("после drop активного — выбирает следующий по ротации и пропускает каналы на cooldown", async () => {
    const A = new FakeChannel({
      id: "A",
      kind: "http",
      url: "https://a",
      connectPlan: ["ok"],
      requestPlan: ok({ A: 1 }),
    });
    const B = new FakeChannel({
      id: "B",
      kind: "http",
      url: "https://b",
      connectPlan: ["ok"],
      requestPlan: ok({ B: 1 }),
    });
    const C = new FakeChannel({
      id: "C",
      kind: "http",
      url: "https://c",
      connectPlan: ["ok"],
      requestPlan: ok({ C: 1 }),
    });

    const m = new ChannelManager([A as any, B as any, C as any]);
    await m.request("/x"); // активный = A

    await m.forceFail("A"); // должен выбрать B
    expect((m as any).activeId).toBe("B");

    await m.forceFail("B"); // следующий — C
    expect((m as any).activeId).toBe("C");
  });

  it("реаниматор: канал ушёл в unavailable → планируется recheck и возвращается в idle", async () => {
    const A = new FakeChannel({
      id: "A",
      kind: "http",
      url: "https://a",
      connectPlan: ["ok"],
      requestPlan: [{ kind: "transport" }], // первый запрос уронит канал
    });
    const B = new FakeChannel({
      id: "B",
      kind: "http",
      url: "https://b",
      connectPlan: ["ok"],
      requestPlan: ok({}),
    });

    const m = new ChannelManager([A as any, B as any]);

    // ⚠️ сначала конфиг реаниматора, потом — падение и планирование
    (m as any).recheckCfg.initialMs = 50;
    (m as any).recheckCfg.maxMs = 50;

    await m.request("/x").catch(() => undefined);

    expect((m as any).activeId).toBe("B");
    expect(A.state).toBe("unavailable");

    // следующий connect A должен пройти
    A.connectPlan = ["ok"];

    // дожидаемся срабатывания таймера и async-части обработчика
    await vi.advanceTimersByTimeAsync(60);

    expect(A.state).toBe("idle");
  });

  it("оффлайн по WS code=1006: запросы падают 'OFFLINE', online возвращает в работу", async () => {
    const WS = new FakeChannel({
      id: "W",
      kind: "ws",
      url: "wss://ws",
      connectPlan: ["ok"],
      requestPlan: ok({ pong: true }),
    });
    const HTTP = new FakeChannel({
      id: "H",
      kind: "http",
      url: "https://h",
      connectPlan: ["ok"],
      requestPlan: ok({ ok: true }),
    });

    const m = new ChannelManager([WS as any, HTTP as any]);

    await m.request("/x").catch(() => undefined);

    WS.emitDown(1006);

    await expect(m.request("/y")).rejects.toMatchObject({ message: "OFFLINE" });

    WS.emitUp();

    const r = await m.request("/z").catch(() => undefined);
    expect(r).toBeDefined();
  });

  it("буферизация/лок: параллельные запросы делят выбор активного (connect вызывается один раз)", async () => {
    const A = new FakeChannel({
      id: "A",
      kind: "http",
      url: "https://a",
      connectPlan: ["ok"],
      requestPlan: ok({ ok: true }),
    });
    const B = new FakeChannel({
      id: "B",
      kind: "http",
      url: "https://b",
      connectPlan: ["ok"],
      requestPlan: ok({ ok: true }),
    });

    const m = new ChannelManager([A as any, B as any]);

    const p1 = m.request("/x");
    const p2 = m.request("/x");

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBeDefined();
    expect(r2).toBeDefined();
    expect(A.connectCalls).toBe(1); // thanks to withSelectionLock
  });
});
