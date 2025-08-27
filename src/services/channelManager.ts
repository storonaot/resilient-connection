import { ChannelManager } from "./ChannelManagerClass";
import { allUnavailable, someUnavailable, allAvailable } from "./data";

const manager = new ChannelManager(someUnavailable);

let initialized = false;

export async function getManager(): Promise<ChannelManager> {
  if (!initialized) {
    await manager.init();
    initialized = true;
  }
  return manager;
}
