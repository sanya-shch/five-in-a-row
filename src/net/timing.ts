// How long the connection layer waits before it decides somebody is gone.
export interface Timing {
  // how often each side says "still here"
  readonly heartbeatMs: number;
  // silence longer than this counts as a dropped connection
  readonly timeoutMs: number;
  // how long the host keeps a dropped player's seat before removing them
  readonly graceMs: number;
}

export const DEFAULT_TIMING: Timing = {
  heartbeatMs: 3_000,
  timeoutMs: 10_000,
  graceMs: 40_000,
};
