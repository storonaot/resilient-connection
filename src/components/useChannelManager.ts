import { useEffect, useMemo, useRef, useState } from "react";
import { Nullable } from "@/arch/services/types";
import { ChannelManager, ChannelsSnapshot } from "@/services/ChannelManager";
import { Channel } from "@/services/Channels";

type UseChannelManagerResult = {
  manager: ChannelManager;
  snapshot: Nullable<ChannelsSnapshot>;
  refresh: () => void; // вручную запросить новый снапшот
};

/**
 * Инициализирует ChannelManager один раз и подписывается на "channels:snapshot".
 * Важно: передавайте стабильный массив каналов (одни и те же инстансы).
 */
export function useChannelManager(
  channels: Channel[]
): UseChannelManagerResult {
  // Создаём менеджер только один раз
  const managerRef = useRef<ChannelManager | null>(null);
  if (managerRef.current == null) {
    managerRef.current = new ChannelManager(channels);
  }
  const manager = managerRef.current;

  const [snapshot, setSnapshot] = useState<ChannelsSnapshot | null>(null);

  useEffect(() => {
    const handler = (snap: ChannelsSnapshot) => setSnapshot(snap);

    manager.on("channels:snapshot", handler);

    // сразу после подписки запросим первый снапшот
    manager.emitSnapshot();

    return () => {
      manager.off("channels:snapshot", handler);
    };
  }, [manager]);

  const refresh = useMemo(() => () => manager.emitSnapshot(), [manager]);

  return { manager, snapshot, refresh };
}
