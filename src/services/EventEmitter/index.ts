// Словарь: имя события -> тип его payload
export type EventMap = Record<string, unknown>;
type Handler<T> = (payload: T) => void;

export class EventEmitter<Events extends EventMap> {
  // для каждого события держим свой Set хендлеров нужного типа
  private listeners: { [K in keyof Events]?: Set<Handler<Events[K]>> } = {};

  on<K extends keyof Events>(
    event: K,
    handler: Handler<Events[K]>
  ): () => void {
    let set = this.listeners[event];
    if (set == null) {
      set = new Set<Handler<Events[K]>>();
      this.listeners[event] = set;
    }
    set.add(handler);

    return () => {
      set.delete(handler);
      if (set.size === 0) delete this.listeners[event];
    };
  }

  off<K extends keyof Events>(event: K, handler: Handler<Events[K]>): void {
    const set = this.listeners[event];
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) delete this.listeners[event];
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners[event];
    if (!set) return;
    // копию, чтобы безопасно удалять хендлеры внутри коллбэков
    for (const handler of [...set]) handler(payload);
  }
}
