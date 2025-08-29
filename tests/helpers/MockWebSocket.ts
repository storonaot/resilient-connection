export class MockWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState = MockWebSocket.CONNECTING;
  url: string;
  onopen: ((ev: Event) => any) | null = null;
  onerror: ((ev: Event) => any) | null = null;
  onclose: ((ev: CloseEvent) => any) | null = null;
  onmessage: ((ev: MessageEvent) => any) | null = null;

  constructor(url: string) {
    super();
    this.url = url;
    // эмулируем успешное открытие на следующий тик
    queueMicrotask(() => {
      this.readyState = MockWebSocket.OPEN;
      const ev = new Event("open");
      this.onopen?.(ev);
      this.dispatchEvent(ev);
    });
  }

  send(_data: string) {
    // Ничего не делаем — ответа не будет, что и нужно для таймаута
    if (this.readyState !== MockWebSocket.OPEN) {
      const ev = new Event("error");
      this.onerror?.(ev);
      this.dispatchEvent(ev);
      throw new Error("socket not open");
    }
  }

  close(code = 1000, reason = "") {
    this.readyState = MockWebSocket.CLOSED;
    const ev = new CloseEvent("close", { code, reason, wasClean: true });
    this.onclose?.(ev);
    this.dispatchEvent(ev);
  }
}
