import type {
  ChannelID,
  ChannelOptions,
  ChannelState,
  ChannelType,
  Nullable,
} from "./types";

const DEFAULT_CHANNEL_STATE: ChannelState = "idle";

export abstract class Channel {
  private id: ChannelID;
  private type: ChannelType;
  private url: string;
  private priority: number;
  private state: ChannelState = DEFAULT_CHANNEL_STATE;
  private pingUrl: Nullable<string>;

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
  // abstract fail(reason?: string): void;
}

// import { ChannelID, ChannelOptions, ChannelState, ChannelType } from "./types";

// const DEFAULT_STATE: ChannelState = "idle";

// export abstract class Channel {
//   private id: ChannelID;
//   private type: ChannelType;
//   private url: string;
//   private pingUrl?: string;
//   private priority: number = 0;
//   private state: ChannelState = DEFAULT_STATE;

//   constructor(options: ChannelOptions) {
//     this.id = options.id;
//     this.type = options.type;
//     this.url = options.url;
//     this.priority = options.priority || 0;

//     this.pingUrl = options.pingUrl;
//     this.state = options.state || DEFAULT_STATE;
//   }

//   getId() {
//     return this.id;
//   }

//   getUrl() {
//     return this.url;
//   }

//   getPingUrl() {
//     return this.pingUrl;
//   }

//   getPriority() {
//     return this.priority;
//   }

//   getState() {
//     return this.state;
//   }

//   setType(type: ChannelType) {
//     this.type = type;
//   }

//   setState(nextState: ChannelState): void {
//     this.state = nextState;
//   }

//   abstract connect(): Promise<void>;
//   abstract checkHealth(): Promise<boolean>;
//   abstract disconnect(): Promise<void>;
//   abstract fail(): Promise<void>;
// }

// export class HttpChannel extends Channel {
//   constructor(options: Omit<ChannelOptions, "type">) {
//     super({ ...options, type: "http" });
//   }

//   async connect(): Promise<void> {
//     const url = this.getUrl();

//     try {
//       const response = await fetch(url, { method: "HEAD" });

//       if (response.ok) {
//         this.setState("connected");
//       } else {
//         this.setState("unavailable");
//         throw new Error(
//           `HTTP channel responded with status: ${response.status}`
//         );
//       }
//     } catch (error) {
//       this.setState("unavailable");
//       throw new Error(
//         `Failed to connect HTTP channel: ${(error as Error).message}`
//       );
//     }
//   }

//   async disconnect(): Promise<void> {
//     this.setState("idle");
//     console.log(`[Manager] Channel ${this.getId()} switched to idle`);
//   }

//   fail(message) {
//     this.setState("unavailable");
//   }

//   async checkHealth(): Promise<boolean> {
//     const url = this.getPingUrl() || this.getUrl();

//     try {
//       const response = await fetch(url, { method: "HEAD" });
//       return response.ok;
//     } catch {
//       return false;
//     }
//   }
// }
