import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ChannelManager } from "@/services/ChannelManager";
import { HttpChannel, WsChannel } from "@/services/Channels";
import { MockWebSocket } from "./helpers/MockWebSocket";

// ———————————————————————————————————————————————
// Утилиты теста
// ———————————————————————————————————————————————
const normalizeUrl = (input: any): string => {
  if (typeof input === "string") return input;
  // URL
  if (typeof URL !== "undefined" && input instanceof URL)
    return input.toString();
  // Request (в среде undici может быть доступен)
  if (typeof Request !== "undefined" && input instanceof Request)
    return input.url;
  return String(input);
};

describe("[timeouts]", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-08-29T10:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("HTTP: таймаут запроса -> ChannelUnavailableError('TIMEOUT') и фейловер на следующий канал", async () => {
    // Каналы: A таймаутится на /x, B отвечает ok
    const A = new HttpChannel({
      id: "A",
      url: "https://a.test",
      defaultHeaders: {},
    });
    const B = new HttpChannel({
      id: "B",
      url: "https://b.test",
      defaultHeaders: {},
    });
    const m = new ChannelManager([A as any, B as any]);

    // Мокаем fetch глобально через stubGlobal (без войн типов)
    const fetchMock = vi.fn(async (input: any, init?: any) => {
      const url = normalizeUrl(input);

      // CONNECT A (GET https://a.test) — 200
      if (url === "https://a.test") {
        return new Response("", { status: 200 });
      }
      // REQUEST A (GET https://a.test/x) — висим до abort
      if (url === "https://a.test/x") {
        return new Promise((_resolve, reject) => {
          const signal: AbortSignal | undefined = init?.signal;
          const onAbort = () => {
            const err = new Error("aborted");
            (err as any).name = "AbortError";
            reject(err);
          };
          if (signal?.aborted) onAbort();
          else signal?.addEventListener("abort", onAbort, { once: true });
        });
      }

      // CONNECT B (GET https://b.test) — 200
      if (url === "https://b.test") {
        return new Response("", { status: 200 });
      }
      // REQUEST B (GET https://b.test/x) — 200 JSON
      if (url === "https://b.test/x") {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      throw new Error(`unexpected fetch url: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock as any);

    // Выполняем запрос через менеджер
    const p = m.request<{ ok: boolean }>("/x", { timeoutMs: 50 });

    // Прокручиваем время, чтобы сработал AbortController
    await vi.advanceTimersByTimeAsync(60);

    const res = await p;
    expect(res.ok).toBe(true);
    expect((m as any).activeId).toBe("B");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("WS: отсутствие ответа -> таймаут по init.timeoutMs с ChannelUnavailableError('TIMEOUT')", async () => {
    const prevWS = (globalThis as any).WebSocket;
    (globalThis as any).WebSocket = MockWebSocket as any;

    try {
      const ws = new WsChannel({ id: "W", url: "wss://ws.test" });

      // 1) СНАЧАЛА вешаем обработчик (через expect), он сразу привяжет .catch к p
      const p = ws.request("/echo", { body: { ping: true }, timeoutMs: 50 });
      const assertion = expect(p).rejects.toMatchObject({ message: "TIMEOUT" });

      // 2) Потом прокручиваем таймеры → произойдёт reject, но уже с attached .catch
      await vi.advanceTimersByTimeAsync(60);

      // 3) Дождаться assert
      await assertion;

      // и только потом любые дополнительные проверки:
      expect(ws.state).toBe("unavailable");
      expect(ws.lastFailAt).toBeDefined();
      expect(ws.state).toBe("unavailable");
      expect(ws.lastFailAt).toBeDefined();
    } finally {
      (globalThis as any).WebSocket = prevWS;
    }
  });
});
