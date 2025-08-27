export type ChannelType = "http" | "ws";
export type ChannelState = "idle" | "connected" | "unavailable";
export type ChannelID = string | number;

export type ChannelOptions = {
  id: ChannelID;
  type: ChannelType;
  url: string;
  priority: number;
  pingUrl?: string;
};

// utils
export type Nullable<T> = T | null;
