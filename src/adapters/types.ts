import type { AgentKind, Session } from '../core/schema.js';

export interface DiscoverOptions {
  /** Override the home directory (tests, or `--home`). */
  home?: string;
}

export interface LoadResult {
  sessions: Session[];
  files: number;
  lines: number;
  malformedLines: number;
}

export interface Adapter {
  kind: AgentKind;
  displayName: string;
  /** Directory the adapter reads logs from. */
  logRoot(opts?: DiscoverOptions): string;
  /** All raw log files on this machine. */
  discover(opts?: DiscoverOptions): Promise<string[]>;
  /** Parse files into normalized sessions (merging sessions split across files). */
  load(files: string[]): Promise<LoadResult>;
}
