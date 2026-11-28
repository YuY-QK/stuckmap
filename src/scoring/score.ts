import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.js';
import type { EpisodeRecord } from '../core/store.js';
import type { SignalId } from '../signals/types.js';
import { scoreRecords, weightOf as coreWeightOf, type CoreFileScore, type CoreScoreResult } from './core.js';

export type { SignalTally } from './core.js';

export interface FileScore extends CoreFileScore {
  exists: boolean;
}

export interface ScoreResult extends Omit<CoreScoreResult, 'files'> {
  files: FileScore[];
}

export function weightOf(cfg: Config, signal: SignalId, units: number): number {
  return coreWeightOf(cfg, signal, units);
}

/** Score records for a repository; adds whether each file still exists in the working tree. */
export function score(records: EpisodeRecord[], cfg: Config, repoRoot: string): ScoreResult {
  const result = scoreRecords(records, cfg);
  return { ...result, files: result.files.map((f) => ({ ...f, exists: existsSync(path.join(repoRoot, f.file)) })) };
}
