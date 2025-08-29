import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ChannelManager } from "@/services/ChannelManager";
import { FakeChannel } from "./helpers/fakes";
import { ReqPath } from "@/services/Channels";

// простая фабрика «успешного» ответа: МУТАБЕЛЬНЫЙ массив!
const ok = <T>(data: T) => [{ kind: "ok", data }] as any[];

describe("preemption / возвращение к более приоритетному", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-08-29T10:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("immediate: когда более приоритетный (A) восстановился → свитч с B на A без активных запросов", async () => {
    const A = new FakeChannel({
      id: "A",
      kind: "http",
      url: "https://a",
      connectPlan: ["fail"],
      requestPlan: ok({ a: 1 }),
    });
    const B = new FakeChannel({
      id: "B",
      kind: "http",
      url: "https://b",
      connectPlan: ["ok"],
      requestPlan: ok({ b: 1 }),
    });

    const m = new ChannelManager([A as any, B as any]);

    const res1 = await m.request<{ b: number }>("/x");
    expect(res1.b).toBe(1);
    expect((m as any).activeId).toBe("B");
    expect(A.state).toBe("unavailable");

    // ускоряем реаниматор и ПЕРЕПЛАНИРУЕМ таймер прямо сейчас
    (m as any).recheckCfg.initialMs = 10;
    (m as any).recheckCfg.maxMs = 10;
    A.connectPlan = ["ok"]; // A «починился»
    m.recheckAllUnavailableNow(); // <-- ВАЖНО: сбросить старый таймер и поставить 0/10ms

    await vi.runOnlyPendingTimersAsync(); // запускаем attemptRecheck() немедленно

    expect((m as any).activeId).toBe("A"); // авто-возврат к A
  });

  it("deferred: если есть выполняющийся запрос с switchPolicy:'deferred' → свитч откладывается до конца запроса", async () => {
    const A = new FakeChannel({
      id: "A",
      kind: "http",
      url: "https://a",
      connectPlan: ["fail"],
      requestPlan: ok({ a: 1 }),
    });
    const B = new FakeChannel({
      id: "B",
      kind: "http",
      url: "https://b",
      connectPlan: ["ok"],
      requestPlan: ok({ b: 1 }),
    });

    const m = new ChannelManager([A as any, B as any]);

    await m.request("/init");
    expect((m as any).activeId).toBe("B");

    // медленный deferred-запрос на B
    const originalRequest = B.request.bind(B);
    (B as any).request = (path: ReqPath, init?: any) =>
      new Promise((resolve, reject) => {
        setTimeout(() => {
          originalRequest(path, init).then(resolve, reject);
        }, 100);
      });

    const pDeferred = m.request("/work", { switchPolicy: "deferred" });

    // A оживает, перепланируем реаниматор сейчас (пока deferred в полёте)
    (m as any).recheckCfg.initialMs = 10;
    (m as any).recheckCfg.maxMs = 10;
    A.connectPlan = ["ok"];
    m.recheckAllUnavailableNow(); // <-- ставим моментальную перепроверку

    await vi.advanceTimersToNextTimerAsync(); // дергаем только recheck (0/10мс), не трогаем 100мс задержку
    expect((m as any).activeId).toBe("B"); // свитч отложен (есть deferred в полёте)

    // завершаем deferred-запрос
    await vi.advanceTimersByTimeAsync(100);
    await pDeferred;

    // после освобождения окна finally вызывает maybeRunPendingPreemption() (await внутри)
    expect((m as any).activeId).toBe("A");
  });
});
