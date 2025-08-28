import { Nullable } from "@/arch/services/types";
import { ChannelSnapshotItem } from "@/services/ChannelManager";
import type { FC } from "react";

type ActiveChannelProps = {
  channel: Nullable<ChannelSnapshotItem>;
};

const formatTs = (ts?: number) => (ts ? new Date(ts).toLocaleString() : "—");

export const ActiveChannel: FC<ActiveChannelProps> = ({ channel }) => {
  const shellBase = "rounded-2xl border p-4 transition";
  const shellColor = channel
    ? "bg-green-50 border-green-200 text-gray-900 dark:bg-green-900/20 dark:border-green-700/40 dark:text-gray-100"
    : "bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-900/20 dark:border-amber-700/40 dark:text-amber-100";

  return (
    <div className={`${shellBase} ${shellColor}`}>
      {channel ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm">Активный канал:</span>
            <span
              className={[
                "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                "text-gray-600 border-gray-300 bg-white/60",
                "dark:text-gray-300 dark:border-gray-700 dark:bg-zinc-800/60",
              ].join(" ")}
            >
              {channel.kind ?? "—"}
            </span>
            <span className="text-sm text-gray-700 dark:text-gray-300">
              #{String(channel.id)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="inline-flex items-center rounded-md px-2 py-0.5 ring-1 bg-green-100 text-green-800 ring-green-200 dark:bg-green-900/30 dark:text-green-300 dark:ring-green-700/50">
              connected
            </span>

            <span className="text-gray-700 dark:text-gray-300">
              latency:{" "}
              <span className="font-semibold">
                {channel.lastLatencyMs != null
                  ? `${channel.lastLatencyMs} ms`
                  : "—"}
              </span>
            </span>

            <span className="text-gray-700 dark:text-gray-300">
              lastOk:{" "}
              <span className="font-semibold">
                {formatTs(channel.lastOkAt)}
              </span>
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-amber-800 dark:text-amber-200">
            Активный канал не выбран
          </span>
          <span className="text-xs text-amber-700 dark:text-amber-300">
            выполните запрос или подключите поток
          </span>
        </div>
      )}
    </div>
  );
};
