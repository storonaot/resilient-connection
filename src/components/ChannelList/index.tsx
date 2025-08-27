"use client";
import { getManager } from "@/services/channelManager";
import { useEffect, useState } from "react";
import { ChannelDescriptor } from "../types";
import { Channel } from "@/services/Channel";
import { ChannelCard } from "../ChannelCard";
import { ChannelID } from "@/services/types";

const mapChannels = (channel: Channel): ChannelDescriptor => ({
  id: channel.getId(),
  name: channel.getId(),
  status: channel.getState(),
  priority: channel.getPriority(),
});

export const ChannelList = () => {
  const [channels, setChannels] = useState<ChannelDescriptor[]>([]);

  const getChannels = async () => {
    const manager = await getManager();
    setChannels(manager.getChannels().map(mapChannels));
  };

  useEffect(() => {
    getChannels();
  }, []);

  const handleMakeActive = async (channelID: ChannelID) => {
    // const manager = await getManager();
    // await manager.makeActive(channelID);
    // setChannels(manager.getChannels().map(mapChannels));
  };

  const handleFail = async (channelID: ChannelID) => {
    // const manager = await getManager();
    // await manager.forceFail(channelID);
    // setChannels(manager.getChannels().map(mapChannels));
  };

  return (
    <div className="p-8 space-y-4">
      <h1 className="text-2xl font-bold">Channel Status Dashboard</h1>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {channels.map((channel) => (
          <ChannelCard
            key={channel.id}
            channel={channel}
            onMakeActive={handleMakeActive}
            onFail={handleFail}
          />
        ))}
      </div>
    </div>
  );
};
