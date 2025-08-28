// ChannelCard.tsx
import { ChannelSnapshotItem } from "@/services/ChannelManager";
import { ChannelID, ChannelState } from "@/services/Channels";
import type { FC } from "react";

type ChannelCardProps = {
  channel: ChannelSnapshotItem;
  isActive: boolean;
};

const formatTs = (ts?: number) => (ts ? new Date(ts).toLocaleString() : "—");

export const ChannelCard: FC<ChannelCardProps> = ({ channel, isActive }) => {
  const shownState: ChannelState = isActive ? "connected" : channel.state;

  const stateClasses =
    shownState === "connected"
      ? "text-green-700 bg-green-50 ring-green-200"
      : shownState === "idle"
      ? "text-amber-700 bg-amber-50 ring-amber-200"
      : "text-red-700 bg-red-50 ring-red-200";

  return (
    <div
      className={[
        "w-full rounded-2xl border bg-white p-4 shadow-sm transition",
        isActive ? "ring-2 ring-green-400" : "ring-0",
      ].join(" ")}
      data-active={isActive}
    >
      <div className="flex items-start justify-between">
        <h3 className="text-base font-semibold">#{String(channel.id)}</h3>
        <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-600">
          {channel.kind ?? "—"}
        </span>
      </div>

      <div className="mt-2 text-sm">
        <span className="font-medium">Status: </span>
        <span
          className={`inline-flex items-center rounded-md px-2 py-0.5 text-sm ring-1 ${stateClasses}`}
        >
          {shownState}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-3 text-xs text-gray-600">
        <div>
          <dt className="font-medium text-gray-700">lastOk</dt>
          <dd className="mt-0.5">{formatTs(channel.lastOkAt)}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-700">lastFail</dt>
          <dd className="mt-0.5">{formatTs(channel.lastFailAt)}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-700">latency</dt>
          <dd className="mt-0.5">
            {channel.lastLatencyMs != null
              ? `${channel.lastLatencyMs} ms`
              : "—"}
          </dd>
        </div>
      </dl>
    </div>
  );
};
