import type { Cancel, Scheduler } from "./scheduler";

export interface ManualScheduler extends Scheduler {
  // moves the clock forward, firing every due timer in order
  advance(ms: number): void;
  readonly pending: number;
}

interface Timer {
  readonly id: number;
  at: number;
  readonly every: number | null;
  readonly run: () => void;
}

// A fake clock for tests: nothing happens until advance() is called.
export function createManualScheduler(start = 0): ManualScheduler {
  let time = start;
  let nextId = 1;
  let timers: Timer[] = [];

  const add = (ms: number, every: number | null, run: () => void): Cancel => {
    const timer: Timer = { id: nextId++, at: time + ms, every, run };
    timers.push(timer);
    return () => {
      timers = timers.filter((t) => t.id !== timer.id);
    };
  };

  return {
    now: () => time,
    after: (ms, run) => add(ms, null, run),
    every: (ms, run) => add(ms, ms, run),
    get pending() {
      return timers.length;
    },
    advance: (ms) => {
      const target = time + ms;
      for (;;) {
        const due = timers
          .filter((timer) => timer.at <= target)
          .sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;

        time = due.at;
        if (due.every === null) {
          timers = timers.filter((timer) => timer.id !== due.id);
        } else {
          due.at += due.every;
        }
        due.run();
      }
      time = target;
    },
  };
}
