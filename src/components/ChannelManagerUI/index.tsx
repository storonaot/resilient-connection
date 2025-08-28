"use client";
import { ChannelCard } from "../ChannelCard";
import { ActiveChannel } from "../ActiveChannel";
import { Logs } from "../Logs";
import { useChannelManager } from "../useChannelManager";
import { HttpChannel, WsChannel } from "@/services/Channels";

const channels = [
  new HttpChannel({
    id: "http-1",
    url: "https://api.example.com",
    defaultHeaders: { Accept: "application/json" },
  }),
  new WsChannel({ id: "ws-1", url: "wss://ws.example.com" }),
  new HttpChannel({
    id: "http-2",
    url: "https://backup.example.com",
    defaultHeaders: {},
  }),
];

export const ChannelManagerUI = () => {
  const { manager, snapshot } = useChannelManager(channels);

  if (!snapshot) return <div>Загрузка…</div>;

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-end justify-between">
        <h2 className="text-xl font-semibold tracking-tight">Каналы связи</h2>
        <span className="text-xs text-gray-500">
          обновлено {new Date(snapshot.timestamp).toLocaleString()}
        </span>
      </div>

      <ActiveChannel channel={snapshot.active} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {snapshot.items.map((channel) => (
          <ChannelCard
            key={channel.id}
            channel={channel}
            isActive={!!snapshot.active}
          />
        ))}
      </div>

      <Logs />
    </div>
  );
};
