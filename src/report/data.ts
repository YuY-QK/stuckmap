import type { SignalId } from '../signals/types.js';
import type { ScoreParams, ScorableRecord } from '../scoring/core.js';

/**
 * Data embedded in the HTML report. Compact (indexes + string tables) because
 * a busy repo can have tens of thousands of episodes. Shared by the Node side,
 * which builds it, and the browser app, which re-scores it under filters.
 * No Node imports here.
 */
export const REPORT_DATA_VERSION = 1;

/** [evidence kind index, text index] */
export type CEvidence = [number, number];
/** [signal index, file index, units, time (epoch s), evidence] — evidence is [] when capped or --no-excerpts */
export type CIncident = [number, number, number, number, CEvidence[]];
/** [agent index, started (epoch s), ended (epoch s), prompt text index or -1, touched file indexes, incidents] */
export type CEpisode = [number, number, number, number, number[], CIncident[]];

export interface ReportFile {
  /** Repo-relative path. */
  p: string;
  /** Line count (0 when missing or too large to read). */
  loc: number;
  exists: boolean;
}

export interface ReportData {
  v: typeof REPORT_DATA_VERSION;
  generatedAt: string;
  version: string;
  /** Repository path with the home directory shown as ~. */
  repo: string;
  repoName: string;
  /** ISO cutoff of the analyzed window; absent = all time. */
  since?: string;
  excerpts: boolean;
  params: ScoreParams & { minExposure: number };
  agents: string[];
  agentNames: string[];
  signals: SignalId[];
  signalLabels: string[];
  evidenceKinds: string[];
  files: ReportFile[];
  texts: string[];
  episodes: CEpisode[];
}

export const EVIDENCE_KINDS = ['error', 'human', 'edit', 'command', 'note'] as const;

export const toSec = (iso: string): number => (iso ? Math.floor(Date.parse(iso) / 1000) : 0);
export const fromSec = (sec: number): string => (sec ? new Date(sec * 1000).toISOString() : '');

/** Expand compact episodes into records the shared scorer understands. */
export function toScorable(data: ReportData, episodes: readonly CEpisode[]): ScorableRecord[] {
  return episodes.map(([, , ended, , touched, incidents]) => ({
    endedAt: fromSec(ended),
    touched: touched.map((i) => data.files[i]!.p),
    incidents: incidents.map(([s, f, units]) => ({ signal: data.signals[s]!, file: data.files[f]!.p, units })),
  }));
}
