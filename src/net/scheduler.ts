// Time is injected so heartbeats and grace periods can be tested without
// waiting: tests drive a manual scheduler, the app uses the system one.
export type Cancel = () => void;

export interface Scheduler {
  now(): number;
  after(ms: number, run: () => void): Cancel;
  every(ms: number, run: () => void): Cancel;
}

export const systemScheduler: Scheduler = {
  now: () => Date.now(),
  after: (ms, run) => {
    const id = setTimeout(run, ms);
    return () => {
      clearTimeout(id);
    };
  },
  every: (ms, run) => {
    const id = setInterval(run, ms);
    return () => {
      clearInterval(id);
    };
  },
};
