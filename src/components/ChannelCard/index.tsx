// ui/ChannelCard.tsx
import { ChannelSnapshotItem } from "@/services/ChannelManager";
import { ChannelState } from "@/services/Channels";
import type { FC } from "react";

type ChannelCardProps = {
  channel: ChannelSnapshotItem;
  isActive: boolean;
  isLoading?: boolean; // новый флаг
};

const formatTs = (ts?: number) => (ts ? new Date(ts).toLocaleString() : "—");

export const ChannelCard: FC<ChannelCardProps> = ({
  channel,
  isActive,
  isLoading,
}) => {
  const shownState: ChannelState | "connected" = isActive
    ? "connected"
    : channel.state;

  const basePill =
    "inline-flex items-center rounded-md px-2 py-0.5 text-xs ring-1";
  const stateClasses =
    shownState === "connected"
      ? "text-green-700 bg-green-50 ring-green-200 dark:text-green-300 dark:bg-green-900/30 dark:ring-green-700/50"
      : shownState === "idle"
      ? "text-amber-700 bg-amber-50 ring-amber-200 dark:text-amber-300 dark:bg-amber-900/30 dark:ring-amber-700/50"
      : "text-red-700 bg-red-50 ring-red-200 dark:text-red-300 dark:bg-red-900/30 dark:ring-red-700/50";

  return (
    <div
      className={[
        "w-full rounded-2xl border p-4 shadow-sm transition",
        "bg-white border-gray-200 text-gray-900",
        "dark:bg-zinc-900 dark:border-zinc-800 dark:text-gray-100",
        isActive ? "ring-2 ring-green-400 dark:ring-green-500" : "ring-0",
      ].join(" ")}
      data-active={isActive}
    >
      <div className="flex items-start justify-between">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
          #{String(channel.id)}
        </h3>
        <span
          className={[
            "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
            "text-gray-600 border-gray-300 bg-white/60",
            "dark:text-gray-300 dark:border-gray-700 dark:bg-zinc-800/60",
          ].join(" ")}
        >
          {channel.kind ?? "—"}
        </span>
      </div>

      <div className="mt-2 text-sm flex items-center gap-2">
        <span className="font-medium text-gray-800 dark:text-gray-200">
          Status:{" "}
        </span>
        <span className={`${basePill} ${stateClasses}`}>{shownState}</span>

        {isLoading && (
          <span
            className={[
              basePill,
              "text-gray-700 bg-gray-100 ring-gray-300",
              "dark:text-gray-300 dark:bg-zinc-800 dark:ring-zinc-700",
            ].join(" ")}
          >
            <svg
              className="mr-1 h-3 w-3 animate-spin"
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
            выполняю запрос…
          </span>
        )}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-3 text-xs">
        <div>
          <dt className="font-medium text-gray-700 dark:text-gray-300">
            lastOk
          </dt>
          <dd className="mt-0.5 text-gray-600 dark:text-gray-400">
            {formatTs(channel.lastOkAt)}
          </dd>
        </div>
        <div>
          <dt className="font-medium text-gray-700 dark:text-gray-300">
            lastFail
          </dt>
          <dd className="mt-0.5 text-gray-600 dark:text-gray-400">
            {formatTs(channel.lastFailAt)}
          </dd>
        </div>
        <div>
          <dt className="font-medium text-gray-700 dark:text-gray-300">
            latency
          </dt>
          <dd className="mt-0.5 text-gray-600 dark:text-gray-400">
            {channel.lastLatencyMs != null
              ? `${channel.lastLatencyMs} ms`
              : "—"}
          </dd>
        </div>
      </dl>
    </div>
  );
};

// // ui/ChannelCard.tsx
// import { ChannelSnapshotItem } from "@/services/ChannelManager";
// import { ChannelState } from "@/services/Channels";
// import type { FC } from "react";

// type ChannelCardProps = {
//   channel: ChannelSnapshotItem;
//   isActive: boolean;
//   isLoading?: boolean; // новый флаг
// };

// const formatTs = (ts?: number) => (ts ? new Date(ts).toLocaleString() : "—");

// export const ChannelCard: FC<ChannelCardProps> = ({
//   channel,
//   isActive,
//   isLoading,
// }) => {
//   const shownState: ChannelState | "connected" = isActive
//     ? "connected"
//     : channel.state;

//   const basePill =
//     "inline-flex items-center rounded-md px-2 py-0.5 text-xs ring-1";
//   const stateClasses =
//     shownState === "connected"
//       ? "text-green-700 bg-green-50 ring-green-200 dark:text-green-300 dark:bg-green-900/30 dark:ring-green-700/50"
//       : shownState === "idle"
//       ? "text-amber-700 bg-amber-50 ring-amber-200 dark:text-amber-300 dark:bg-amber-900/30 dark:ring-amber-700/50"
//       : "text-red-700 bg-red-50 ring-red-200 dark:text-red-300 dark:bg-red-900/30 dark:ring-red-700/50";

//   return (
//     <div
//       className={[
//         "w-full rounded-2xl border p-4 shadow-sm transition",
//         "bg-white border-gray-200 text-gray-900",
//         "dark:bg-zinc-900 dark:border-zinc-800 dark:text-gray-100",
//         isActive ? "ring-2 ring-green-400 dark:ring-green-500" : "ring-0",
//       ].join(" ")}
//       data-active={isActive}
//     >
//       <div className="flex items-start justify-between">
//         <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
//           #{String(channel.id)}
//         </h3>
//         <span
//           className={[
//             "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
//             "text-gray-600 border-gray-300 bg-white/60",
//             "dark:text-gray-300 dark:border-gray-700 dark:bg-zinc-800/60",
//           ].join(" ")}
//         >
//           {channel.kind ?? "—"}
//         </span>
//       </div>

//       <div className="mt-2 text-sm flex items-center gap-2">
//         <span className="font-medium text-gray-800 dark:text-gray-200">
//           Status:{" "}
//         </span>
//         <span className={`${basePill} ${stateClasses}`}>{shownState}</span>

//         {isLoading && (
//           <span
//             className={[
//               basePill,
//               "text-gray-700 bg-gray-100 ring-gray-300",
//               "dark:text-gray-300 dark:bg-zinc-800 dark:ring-zinc-700",
//             ].join(" ")}
//           >
//             <svg
//               className="mr-1 h-3 w-3 animate-spin"
//               viewBox="0 0 24 24"
//               fill="none"
//             >
//               <circle
//                 cx="12"
//                 cy="12"
//                 r="10"
//                 stroke="currentColor"
//                 strokeWidth="3"
//                 opacity="0.25"
//               />
//               <path
//                 d="M22 12a10 10 0 0 1-10 10"
//                 stroke="currentColor"
//                 strokeWidth="3"
//               />
//             </svg>
//             выполняю запрос…
//           </span>
//         )}
//       </div>

//       <dl className="mt-3 grid grid-cols-3 gap-3 text-xs">
//         <div>
//           <dt className="font-medium text-gray-700 dark:text-gray-300">
//             lastOk
//           </dt>
//           <dd className="mt-0.5 text-gray-600 dark:text-gray-400">
//             {formatTs(channel.lastOkAt)}
//           </dd>
//         </div>
//         <div>
//           <dt className="font-medium text-gray-700 dark:text-gray-300">
//             lastFail
//           </dt>
//           <dd className="mt-0.5 text-gray-600 dark:text-gray-400">
//             {formatTs(channel.lastFailAt)}
//           </dd>
//         </div>
//         <div>
//           <dt className="font-medium text-gray-700 dark:text-gray-300">
//             latency
//           </dt>
//           <dd className="mt-0.5 text-gray-600 dark:text-gray-400">
//             {channel.lastLatencyMs != null
//               ? `${channel.lastLatencyMs} ms`
//               : "—"}
//           </dd>
//         </div>
//       </dl>
//     </div>
//   );
// };
