import { describe, expect, it } from "vitest";

import { createManualScheduler } from "./manual-scheduler";

describe("createManualScheduler", () => {
  it("fires a one-shot timer once, at its time", () => {
    const clock = createManualScheduler();
    const fired: number[] = [];
    clock.after(100, () => fired.push(clock.now()));

    clock.advance(99);
    expect(fired).toEqual([]);
    clock.advance(1);
    expect(fired).toEqual([100]);
    clock.advance(500);
    expect(fired).toEqual([100]);
  });

  it("repeats an interval until cancelled", () => {
    const clock = createManualScheduler();
    let count = 0;
    const stop = clock.every(10, () => count++);

    clock.advance(35);
    expect(count).toBe(3);
    stop();
    clock.advance(100);
    expect(count).toBe(3);
  });

  it("runs timers in time order and shows the right time inside each", () => {
    const clock = createManualScheduler();
    const seen: string[] = [];
    clock.after(30, () => seen.push(`b@${clock.now()}`));
    clock.after(10, () => seen.push(`a@${clock.now()}`));
    clock.advance(50);
    expect(seen).toEqual(["a@10", "b@30"]);
    expect(clock.now()).toBe(50);
  });

  it("lets a callback schedule more work that is also due", () => {
    const clock = createManualScheduler();
    const seen: number[] = [];
    clock.after(10, () => {
      seen.push(clock.now());
      clock.after(5, () => seen.push(clock.now()));
    });
    clock.advance(20);
    expect(seen).toEqual([10, 15]);
  });

  it("can cancel a timer before it fires", () => {
    const clock = createManualScheduler();
    let fired = false;
    const cancel = clock.after(10, () => (fired = true));
    cancel();
    clock.advance(20);
    expect(fired).toBe(false);
    expect(clock.pending).toBe(0);
  });
});
