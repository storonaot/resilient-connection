"use client";
import { getManager } from "@/arch/services/channelManager";
import { useEffect, useState } from "react";
import { ChannelDescriptor } from "../types";
import { Channel } from "@/arch/services/Channel";
import { ChannelCard } from "../ChannelCard";

const mapChannels = (channel: Channel): ChannelDescriptor => ({
  id: channel.getId(),
  name: channel.getId(),
  status: channel.getState(),
  priority: channel.getPriority(),
});

export const ChannelList = () => {
  // const [channels, setChannels] = useState<ChannelDescriptor[]>([]);

  // const getChannels = async () => {
  //   const manager = await getManager();

  //   setChannels(manager.getChannels().map(mapChannels));
  // };

  // useEffect(() => {
  //   getChannels();
  // }, []);

  // const handleRequestOk = async () => {
  //   const manager = await getManager();
  //   await manager.request("/posts/1"); // пример; путь подбери по активному
  // };

  // const handleRequestErr = async () => {
  //   const manager = await getManager();
  //   // 4xx для проверки «канал жив, failover не нужен»
  //   await manager.request("/status/404");
  // };

  return (
    <div className="p-8 space-y-4">
      <h1 className="text-2xl font-bold">Channel Status Dashboard</h1>
      {/* <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {channels.map((channel) => (
          <ChannelCard
            key={channel.id}
            channel={channel}
            onRequestOk={handleRequestOk}
            onRequestErr={handleRequestErr}
          />
        ))}
      </div> */}
    </div>
  );
};
