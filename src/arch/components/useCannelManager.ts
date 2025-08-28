// useChannelManagerUI.ts
import { useEffect, useMemo, useState } from "react";
import type { ChannelID } from "@/arch/services/types";
import { ChannelManager } from "@/arch/services/ChannelManagerClass";

type UiState = {
  activeId: ChannelID | null;
  connectingId: ChannelID | null;
  downIds: Set<ChannelID>;
  error: string | null;
};

export function useChannelManagerUI(
  manager: ChannelManager,
  allChannelIds: ChannelID[]
) {
  const [state, setState] = useState<UiState>({
    activeId: null,
    connectingId: null,
    downIds: new Set(),
    error: null,
  });

  // подписки на события менеджера
  useEffect(() => {
    const connectingOff = manager.on("connecting", ({ id }) => {
      setState((s) => ({ ...s, connectingId: id, error: null }));
    });

    const activeChangedOff = manager.on("activeChanged", ({ id }) => {
      setState((s) => ({
        ...s,
        activeId: id,
        connectingId: null, // закончили подключение
        error: null,
      }));
    });

    const channelUnavailableOff = manager.on("channelUnavailable", ({ id }) => {
      setState((s) => {
        const next = new Set(s.downIds);
        next.add(id);
        // если падение было во время попытки коннекта — уберём индикатор
        const connectingId = s.connectingId === id ? null : s.connectingId;
        return { ...s, downIds: next, connectingId };
      });
    });

    const initFailedOff = manager.on("initFailed", ({ message }) => {
      setState((s) => ({ ...s, connectingId: null, error: message }));
    });

    return () => {
      connectingOff();
      activeChangedOff();
      channelUnavailableOff();
      initFailedOff();
    };
  }, [manager]);

  // простой вычислитель статуса для id
  const getStatus = (
    id: ChannelID
  ): "connecting" | "connected" | "unavailable" | "idle" => {
    if (state.connectingId === id) return "connecting";
    if (state.activeId === id) return "connected";
    if (state.downIds.has(id)) return "unavailable";
    return "idle";
  };

  // удобный список для отрисовки
  const items = useMemo(() => {
    return allChannelIds.map((id) => ({ id, status: getStatus(id) }));
  }, [allChannelIds, state.activeId, state.connectingId, state.downIds]);

  return {
    ...state,
    items, // [{ id, status }]
    // прокидываем init, чтобы UI мог стартануть менеджер
    init: () => manager.init(),
  };
}
