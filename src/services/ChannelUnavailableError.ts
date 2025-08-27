export type ErrorReason =
  | "NETWORK"
  | "STATUS_5XX"
  | "STATUS_408"
  | "HEALTHCHECK";

export class ChannelUnavailableError extends Error {
  constructor(
    public readonly channelID: string | number,
    public readonly reason: ErrorReason
  ) {
    super(`[${channelID}] channel down: ${reason}`);
    this.name = "ChannelUnavailableError";
  }
}
