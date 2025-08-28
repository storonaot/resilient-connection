import { ChannelLogEvent } from "@/services/ChannelManager";
import { FC } from "react";

type LogPanelProps = {
  logs: ChannelLogEvent[];
  onClear: () => void;
};

export const LogPanel: FC<LogPanelProps> = ({ logs, onClear }) => {
  const fmt = (ts: number) =>
    new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(ts);

  const phaseClass = (p?: ChannelLogEvent["phase"]) =>
    p === "probe"
      ? "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300"
      : p === "connected"
      ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300"
      : p === "fail"
      ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300"
      : p === "switch"
      ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
      : "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-gray-300";

  const kindClass = (k?: string) =>
    k === "ws"
      ? "bg-violet-100 text-violet-800 dark:bg-violet-900/30 dark:text-violet-300"
      : k === "http"
      ? "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300"
      : "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-gray-300";

  return (
    <div className="mt-4 rounded-2xl border bg-white text-gray-900 dark:bg-zinc-900 dark:text-gray-100 border-gray-200 dark:border-zinc-800">
      <div className="flex items-center justify-between px-3 py-2">
        <h3 className="text-sm font-semibold">Логи</h3>
        <button
          onClick={onClear}
          className="text-xs rounded px-2 py-1 ring-1 ring-gray-300 dark:ring-zinc-700 hover:bg-gray-50 dark:hover:bg-zinc-800"
        >
          очистить
        </button>
      </div>

      <div className="max-h-56 overflow-auto border-t border-gray-200 dark:border-zinc-800 px-3 py-2 font-mono text-[11px] leading-5">
        {logs.length === 0 ? (
          <div className="text-gray-500 dark:text-gray-400">пока пусто</div>
        ) : (
          logs.map((logEvent, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="shrink-0 text-gray-500 dark:text-gray-400">
                {fmt(logEvent.timeStamp)}
              </span>

              {logEvent.phase && (
                <span
                  className={`shrink-0 rounded px-1 ${phaseClass(
                    logEvent.phase
                  )}`}
                >
                  {logEvent.phase}
                </span>
              )}

              {logEvent.channelId != null && (
                <span
                  className={`shrink-0 rounded px-1 ${kindClass(
                    logEvent.channelKind
                  )}`}
                >
                  #{String(logEvent.channelId)}
                  {logEvent.channelKind ? `/${logEvent.channelKind}` : ""}
                </span>
              )}

              <span className="whitespace-pre-wrap">
                {logEvent.message}
                {logEvent.channelUrl ? ` (${logEvent.channelUrl})` : ""}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
