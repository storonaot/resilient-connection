import { ChannelID, ChannelState } from "@/arch/services/types";

export interface ChannelDescriptor {
  id: ChannelID;
  name: string | number;
  status: ChannelState;
  priority: number;
}
