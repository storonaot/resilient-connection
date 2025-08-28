import { Nullable } from "@/arch/services/types";
import { ChannelSnapshotItem } from "@/services/ChannelManager";
import { FC } from "react";

type ActiveChannelProps = {
  channel: Nullable<ChannelSnapshotItem>;
};

const formatTs = (ts?: number) => (ts ? new Date(ts).toLocaleString() : "—");

export const ActiveChannel: FC<ActiveChannelProps> = ({ channel }) => {
  return (
    <div
      className={[
        "rounded-2xl border p-4",
        channel
          ? "bg-green-50 border-green-200"
          : "bg-amber-50 border-amber-200",
      ].join(" ")}
    >
      {channel ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-gray-900">
              Активный канал:
            </span>
            <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-600">
              {channel.kind ?? "—"}
            </span>
            <span className="text-sm text-gray-700">#{String(channel.id)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="inline-flex items-center rounded-md bg-green-100 px-2 py-0.5 text-green-800 ring-1 ring-green-200">
              connected
            </span>
            <span className="text-gray-600">
              latency:{" "}
              <b>
                {channel.lastLatencyMs != null
                  ? `${channel.lastLatencyMs} ms`
                  : "—"}
              </b>
            </span>
            <span className="text-gray-600">
              lastOk: <b>{formatTs(channel.lastOkAt)}</b>
            </span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-amber-800">
            Активный канал не выбран
          </span>
          <span className="text-xs text-amber-700">
            выполните запрос или подключите поток
          </span>
        </div>
      )}
    </div>
  );
};
