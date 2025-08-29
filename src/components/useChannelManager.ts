import { useEffect, useMemo, useState } from "react";
import {
  ChannelLogEvent,
  ChannelManager,
  ChannelsSnapshot,
} from "@/services/ChannelManager";
import { Channel, ChannelID } from "@/services/Channels";
import { Nullable } from "@/arch/services/types";

export function useChannelManager(channels: Channel[]) {
  const manager = useMemo(() => new ChannelManager(channels), []);

  const [snapshot, setSnapshot] = useState<ChannelsSnapshot>(() => ({
    timestamp: Date.now(),
    active: null,
    items: manager["channels"].map((c: any) => ({
      id: c.id,
      state: c.state,
      kind: c.kind,
      lastOkAt: c.lastOkAt,
      lastFailAt: c.lastFailAt,
      lastLatencyMs: c.lastLatencyMs,
    })),
  }));
  const [logs, setLogs] = useState<ChannelLogEvent[]>([]);

  const [busy, setBusy] = useState(false);
  const [probingId, setProbingId] = useState<Nullable<ChannelID>>(null);
  const [requestingId, setRequestingId] = useState<Nullable<ChannelID>>(null);
  const [checkingIds, setCheckingIds] = useState<Set<ChannelID>>(new Set());

  const clearLogs = () => setLogs([]);
  const dropChannel = (id: ChannelID) => manager.forceFail(id);

  useEffect(() => {
    const offSnap = manager.on("channels:snapshot", (snapshot) =>
      setSnapshot(snapshot)
    );
    const offReq = manager.on("channels:request", (event) => {
      if (event.phase === "start") {
        setBusy(true);
        setProbingId(null);
        setRequestingId(null);
      }
      if (event.phase === "probing") {
        setProbingId(event.channelId ?? null);
        setRequestingId(null);
      }
      if (event.phase === "connected") {
        setRequestingId(event.channelId ?? null);
        setProbingId(null);
      }
      if (event.phase === "end") {
        setBusy(false);
        setProbingId(null);
        setRequestingId(null);
      }
    });
    const offLog = manager.on("channels:log", (ev) => {
      // prepend: новые сверху, храним последние 200
      setLogs((prev) => [ev, ...prev].slice(0, 200));
    });

    const offHealth = manager.on("channels:health", (e) => {
      setCheckingIds((prev) => {
        const next = new Set(prev);
        if (e.phase === "check") next.add(e.channelId);
        if (e.phase === "ok" || e.phase === "fail") next.delete(e.channelId);
        return next;
      });
    });

    // сразу спросим снапшот
    manager.emitSnapshot();

    return () => {
      offSnap();
      offReq();
      offLog();
      offHealth();
    };
  }, [manager]);

  return {
    manager,
    snapshot,
    busy,
    probingId,
    requestingId,
    logs,
    clearLogs,
    checkingIds,
    dropChannel,
  };
}
