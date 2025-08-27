import type {
  ChannelID,
  ChannelOptions,
  ChannelState,
  ChannelType,
  Nullable,
} from "./types";

const DEFAULT_CHANNEL_STATE: ChannelState = "idle";

export abstract class Channel {
  private readonly id: ChannelID;
  private readonly type: ChannelType;
  private readonly url: string;
  private readonly priority: number;
  private state: ChannelState = DEFAULT_CHANNEL_STATE;
  private readonly pingUrl: Nullable<string>;

  constructor({ id, type, url, priority, pingUrl }: ChannelOptions) {
    this.id = id;
    this.type = type;
    this.url = url;
    this.priority = priority;
    this.pingUrl = pingUrl || null;
  }

  protected getUrl() {
    return this.url;
  }

  public getId() {
    return this.id;
  }

  public getState() {
    return this.state;
  }

  protected setState(state: ChannelState) {
    this.state = state;
  }

  getPriority() {
    return this.priority;
  }

  abstract connect(): Promise<void>;
  abstract request(path: string, options?: RequestInit): Promise<Response>;
  // abstract disconnect(): void;
  // healthCheck(): Promise<ChannelState>;
}
