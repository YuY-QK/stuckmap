import type { Config } from '../config.js';
import type { ScopedEpisode } from '../core/scope.js';

/** Stuck signals (docs/design.md §2.2). S2 is split into thrash + revert so each has its own weight. */
export const SIGNAL_IDS = [
  'edit_miss',
  'edit_thrash',
  'edit_revert',
  'search_flail',
  'shell_fail',
  'human_correction',
  'permission_denied',
  'abandon',
] as const;

export type SignalId = (typeof SIGNAL_IDS)[number];

export const DEFAULT_WEIGHTS: Record<SignalId, number> = {
  edit_miss: 3,
  edit_thrash: 1,
  edit_revert: 4,
  search_flail: 1,
  shell_fail: 2,
  human_correction: 5,
  permission_denied: 3,
  abandon: 2,
};

export const SIGNAL_LABELS: Record<SignalId, string> = {
  edit_miss: 'failed edit',
  edit_thrash: 'edit thrash',
  edit_revert: 'edit reverted',
  search_flail: 'search flail',
  shell_fail: 'command failed',
  human_correction: 'human correction',
  permission_denied: 'permission denied',
  abandon: 'abandoned',
};

export interface Evidence {
  kind: 'error' | 'human' | 'edit' | 'command' | 'note';
  /** Already redacted and truncated. */
  text: string;
}

/**
 * One signal hit on one file. `units` × the configured weight = its friction score,
 * so changing weights never requires re-reading the logs.
 */
export interface Incident {
  signal: SignalId;
  file: string;
  units: number;
  t: string;
  evidence: Evidence[];
}

export interface SignalContext {
  config: Config;
  /** Repo-relative path for a path mentioned in tool output, or null if it isn't a file of this repo. */
  resolveMentioned(file: string, cwd: string): string | null;
}

export interface Signal {
  id: SignalId;
  /** Pure function of one episode — easy to test in isolation. */
  detect(ep: ScopedEpisode, ctx: SignalContext): Incident[];
}
