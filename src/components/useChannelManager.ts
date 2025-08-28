import { useEffect, useMemo, useState } from "react";
import { ChannelManager, ChannelsSnapshot } from "@/services/ChannelManager";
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

  const [busy, setBusy] = useState(false);
  const [probingId, setProbingId] = useState<Nullable<ChannelID>>(null);
  const [requestingId, setRequestingId] = useState<Nullable<ChannelID>>(null);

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
    // сразу спросим снапшот
    manager.emitSnapshot();

    return () => {
      offSnap();
      offReq();
    };
  }, [manager]);

  return { manager, snapshot, busy, probingId, requestingId };
}
