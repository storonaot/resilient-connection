"use client";

import { useState } from "react";
import { HttpChannel, ReqPath, WsChannel } from "@/services/Channels";
import { useChannelManager } from "../useChannelManager";
import { ActiveChannel } from "../ActiveChannel";
import { ChannelCard } from "../ChannelCard";
import { LogPanel } from "../LogPanel";

const PATH: ReqPath = "/";

const wss1 = "wss://socketsbay.com/wss/v2/1/demo";
const wss2 = "wss://ws.ifelse.io";

const channels = [
  new HttpChannel({
    id: "delay-5",
    url: "https://httpbingo.org/delay/5",
    defaultHeaders: {},
  }),
  new WsChannel({ id: "ws-1", url: wss1 }),
  new WsChannel({ id: "ws-2", url: wss2 }),
  new HttpChannel({
    id: "http-1",
    url: "https://api.example.com",
    defaultHeaders: { Accept: "application/json" },
  }),
  new HttpChannel({
    id: "jsonplaceholder.typicode.com",
    url: "https://jsonplaceholder.typicode.com",
    defaultHeaders: {},
  }),
  new HttpChannel({
    id: "http-2",
    url: "https://backup.example.com",
    defaultHeaders: {},
  }),
  new HttpChannel({
    id: "delay-3",
    url: "https://httpbingo.org/delay/3",
    defaultHeaders: {},
  }),
];

export const ChannelManagerUI = () => {
  const {
    manager,
    snapshot,
    busy,
    probingId,
    requestingId,
    logs,
    clearLogs,
    checkingIds,
    dropChannel,
  } = useChannelManager(channels);
  const [btnBusy, setBtnBusy] = useState(false);

  const handleGlobalRequest = async () => {
    if (btnBusy) return;
    setBtnBusy(true);
    try {
      await manager.request(PATH);
      // снапшот и индикаторы обновятся из событий менеджера
    } catch (e) {
      // опционально: тост/лог
      console.warn(e);
    } finally {
      setBtnBusy(false);
    }
  };

  const activeId = snapshot.active?.id ?? null;

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            Каналы связи
          </h2>

          {/* <span className="text-xs text-gray-500">
            обновлено {new Date(snapshot.timestamp).toLocaleString()}
          </span> */}
        </div>

        <button
          type="button"
          onClick={handleGlobalRequest}
          disabled={btnBusy}
          className={[
            "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm ring-1 transition",
            "bg-gray-50 text-gray-800 ring-gray-300 hover:bg-gray-100",
            "dark:bg-zinc-800 dark:text-gray-100 dark:ring-zinc-700 dark:hover:bg-zinc-700",
            btnBusy ? "opacity-70 cursor-not-allowed" : "cursor-pointer",
          ].join(" ")}
        >
          {btnBusy ? (
            <>
              <svg
                className="h-4 w-4 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
              >
                <circle
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="3"
                  opacity="0.25"
                />
                <path
                  d="M22 12a10 10 0 0 1-10 10"
                  stroke="currentColor"
                  strokeWidth="3"
                />
              </svg>
              выполняю запрос
            </>
          ) : (
            <>
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none">
                <path
                  d="M5 12h14M12 5l7 7-7 7"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              сделать запрос
            </>
          )}
        </button>
      </div>

      <ActiveChannel channel={snapshot.active} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {snapshot.items.map((it) => (
          <ChannelCard
            key={String(it.id)}
            channel={it}
            isActive={activeId === it.id}
            isLoading={busy && (requestingId === it.id || probingId === it.id)}
            isChecking={checkingIds.has(it.id)} // ← подсветка проверки
            onDrop={dropChannel}
          />
        ))}
      </div>

      <LogPanel logs={logs} onClear={clearLogs} />
    </div>
  );
};
