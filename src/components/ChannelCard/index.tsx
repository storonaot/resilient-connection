"use client";

import { FC } from "react";
import { ChannelDescriptor } from "../types";
import { ChannelID } from "@/services/types";

type ChannelCardProps = {
  channel: ChannelDescriptor;
  onMakeActive: (channelID: ChannelID) => Promise<void>;
  onFail: (channelID: ChannelID) => Promise<void>;
};

export const ChannelCard: FC<ChannelCardProps> = ({
  channel,
  onMakeActive,
  onFail,
  onRequest = () => {},
  onRevive = () => {},
}) => {
  return (
    <div className="border p-4 rounded-xl shadow w-full">
      <h3 className="text-lg font-bold">{channel.name}</h3>
      <p className="text-sm text-gray-500">ID: {channel.id}</p>
      <p className="text-sm text-gray-500">Priority: {channel.priority}</p>
      <p className="mt-2">
        Status:{" "}
        <span
          className={
            channel.status === "connected"
              ? "text-green-600"
              : channel.status === "idle"
              ? "text-yellow-600"
              : "text-red-600"
          }
        >
          {channel.status}
        </span>
      </p>
      <div className="flex gap-2 pt-2 justify-end">
        {channel.status === "unavailable" && (
          <button
            onClick={() => onRevive(channel.id)}
            className="px-2 py-1 text-xs border rounded-md 
                 text-green-500 border-green-300 
                 hover:bg-green-50 hover:text-green-600 transition"
          >
            Реанимировать
          </button>
        )}

        {channel.status === "idle" && (
          <button
            onClick={() => onMakeActive(channel.id)}
            className="px-2 py-1 text-xs border rounded-md 
                 text-purple-500 border-purple-300 
                 hover:bg-purple-50 hover:text-purple-600 transition"
          >
            Сделать активным
          </button>
        )}

        {channel.status === "connected" && (
          <>
            <button
              onClick={() => onRequest(channel.id)}
              className="px-2 py-1 text-xs border rounded-md 
                     text-blue-400 border-blue-300 
                     hover:bg-blue-50 hover:text-blue-600 transition"
            >
              Запрос
            </button>
            <button
              onClick={() => onFail(channel.id)}
              className="px-2 py-1 text-xs border rounded-md 
                     text-red-400 border-red-300 
                     hover:bg-red-50 hover:text-red-600 transition"
            >
              Уронить
            </button>
          </>
        )}
      </div>
    </div>
  );
};
