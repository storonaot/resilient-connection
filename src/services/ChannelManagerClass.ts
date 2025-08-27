import { Channel } from "./Channel";
import { customLogger } from "./custom-logger";
import { Nullable } from "./types";

export class ChannelManager {
  private isInitialized = false;

  private unavailableStack: Channel[] = [];
  private idleStack: Channel[] = [];
  private activeChannel: Nullable<Channel> = null;

  constructor(channels: Channel[]) {
    if (channels.length === 0) {
      throw new Error("ChannelManager requires at least one channel");
    }

    // сортируем по приоритету
    this.idleStack = channels.sort(
      (channelA, channelB) => channelB.getPriority() - channelA.getPriority()
    );
  }

  getChannels(): Channel[] {
    return this.activeChannel
      ? [this.activeChannel, ...this.idleStack, ...this.unavailableStack]
      : [...this.idleStack, ...this.unavailableStack];
  }

  async init() {
    if (this.isInitialized) {
      throw new Error("ChannelManager is already initialized");
    }

    this.isInitialized = true;

    while (this.idleStack.length > 0) {
      const candidate = this.idleStack.pop()!; // верхний по приоритету
      const candidateID = candidate.getId();

      try {
        await candidate.connect();
        this.activeChannel = candidate;
        customLogger.info(`[Manager] Active channel set: ${candidateID}`);
        return; // нашли рабочий — стоп
      } catch (error) {
        this.unavailableStack.push(candidate);
        customLogger.warn(
          `[Manager] Channel ${candidateID} failed, moved to failedStack`
        );
      }
    }

    throw new Error("No available channels to connect");
  }
}

// import { Channel } from "./Channel";
// import { ChannelID } from "./types";

// type Nullable<T> = T | null;

// export class ChannelManager {
//   private channels: Channel[];
//   private activeChannel: Nullable<Channel> = null;

//   constructor(channels: Channel[]) {
//     this.channels = this.channels = channels.sort(
//       (a, b) => a.getPriority() - b.getPriority()
//     );
//   }

//   async init(): Promise<void> {
//     for (const channel of this.channels) {
//       if (channel.getState() === "idle") {
//         try {
//           await channel.connect();
//           this.activeChannel = channel;
//           console.log(`[Manager] Connected to channel: ${channel.getId()}`);
//           return;
//         } catch (error) {
//           console.warn(
//             `[Manager] Failed to connect to ${channel.getId()}:`,
//             error
//           );
//         }
//       }
//     }

//     throw new Error("No available channels to connect");
//   }

//   getChannels(): Channel[] {
//     return this.channels;
//   }

//   async makeActive(channelId: ChannelID) {
//     // const next = this.channels.find((cannel) => cannel.getId() === channelId);
//     // if (!next) {
//     //   throw new Error(`Channel with id=${channelId} not found`);
//     // }
//     // const activeChannelID = this.activeChannel?.getId();
//     // if (activeChannelID === channelId) {
//     //   console.log(`[Manager] Channel ${channelId} is already active`);
//     //   return;
//     // }
//     // if (this.activeChannel) {
//     //   await this.activeChannel.disconnect();
//     // }
//     // try {
//     //   await next.connect();
//     //   this.activeChannel = next;
//     //   console.log(`[Manager] Channel ${channelId} is now active`);
//     // } catch (error) {
//     //   next.setState("unavailable");
//     //   console.error(
//     //     `[Manager] Failed to activate channel ${channelId}, marked unavailable`
//     //   );
//     // }
//   }

//   forceFail(channelId: ChannelID) {
//     // const channel = this.channels.find(
//     //   (cannel) => cannel.getId() === channelId
//     // );
//     // if (!channel) {
//     //   console.warn(`[Manager] Channel ${channelId} not found`);
//     //   return;
//     // }
//     // channel.setState("unavailable");
//     // console.log(`[Manager] Channel ${channelId} was force failed`);
//     // if (this.activeChannel?.getId() === channelId) {
//     //   this.activeChannel = null;
//     //   console.log(`[Manager] Active channel ${channelId} is now null`);
//     // }
//   }

//   // revive(channelId: ChannelID) {}

//   // getActiveChannel(): Channel {}

//   // request(path, options) {}
// }

// // скорее всего нам нужно будет хранить несколько структур данных -
// // одна для отвалившихся каналов чтобы их периодически проверять,
// // другая для каналов находящихся в idle - из этой стопки брать
// // новый канал если текущий отвалился, если стопка опустела - пытаться брать
// // и реанимировать отвалившийся один за другим и только после этого выдавать
// // ошибку пользователю о том что все каналы недоступны
