import { setTimeout as sleep } from "node:timers/promises";

// A real timer pause, not a microtask or setImmediate: the child gives other
// work CPU time even when its own filesystem operations resolve quickly.
const CPU_SLICE_US = 20_000;
const PAUSE_MS = 20;

/** Call only between work units, never inside a SQLite transaction. */
export type WorkspaceIndexPause = () => Promise<void> | undefined;

export interface WorkspaceIndexPacing {
  pause: WorkspaceIndexPause;
  pausedMs: () => number;
}

export function createWorkspaceIndexPacing(): WorkspaceIndexPacing {
  let start = process.cpuUsage();
  let pausedMs = 0;
  return {
    pause: () => {
      const { user, system } = process.cpuUsage(start);
      if (user + system < CPU_SLICE_US) return;
      const before = performance.now();
      return sleep(PAUSE_MS).then(() => {
        pausedMs += Math.min(PAUSE_MS, performance.now() - before);
        start = process.cpuUsage();
      });
    },
    pausedMs: () => pausedMs,
  };
}
