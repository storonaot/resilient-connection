type Handler<T = any> = (payload: T) => void;

export class EventEmitter {
  private listeners = new Map<string, Handler[]>();

  on<T = any>(event: string, handler: Handler<T>) {
    const list = this.listeners.get(event) ?? [];
    list.push(handler as Handler);
    this.listeners.set(event, list);
  }

  off<T = any>(event: string, handler: Handler<T>) {
    const list = this.listeners.get(event);
    if (!list) return;
    this.listeners.set(
      event,
      list.filter((h) => h !== handler)
    );
  }

  emit<T = any>(event: string, payload: T) {
    const list = this.listeners.get(event);
    if (!list) return;
    for (const h of list) h(payload);
  }
}
