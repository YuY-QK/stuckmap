import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.js';
import type { EpisodeRecord } from '../core/store.js';
import type { SignalId } from '../signals/types.js';

/**
 * Scoring (docs/design.md §2.3):
 *   raw(f)      = Σ weight(signal) × units          over f's incidents
 *   exposure(f) = episodes that touched f
 *   score(f)    = (raw + α·μ) / (exposure + α)      μ = repo-wide friction per touch
 * The Bayesian average stops a file seen once from topping the list on one bad run,
 * and stops heavily used files from ranking high just for being used.
 */
export interface SignalTally {
  count: number;
  weight: number;
}

export interface FileScore {
  file: string;
  score: number;
  raw: number;
  exposure: number;
  signals: Partial<Record<SignalId, SignalTally>>;
  lastAt: string;
  exists: boolean;
}

export interface ScoreResult {
  episodes: number;
  /** Repo Friction Index: average friction per episode. */
  rfi: number;
  /** Repo-wide friction per file touch, the prior in the Bayesian average. */
  mu: number;
  files: FileScore[];
}

const round = (n: number) => Math.round(n * 100) / 100;

export function weightOf(cfg: Config, signal: SignalId, units: number): number {
  return cfg.disable.includes(signal) ? 0 : cfg.weights[signal] * units;
}

export function score(records: EpisodeRecord[], cfg: Config, repoRoot: string): ScoreResult {
  const files = new Map<string, { raw: number; exposure: number; signals: Map<SignalId, SignalTally>; lastAt: string }>();
  const get = (file: string) => {
    let f = files.get(file);
    if (!f) {
      f = { raw: 0, exposure: 0, signals: new Map(), lastAt: '' };
      files.set(file, f);
    }
    return f;
  };

  let totalRaw = 0;
  for (const r of records) {
    const exposed = new Set([...r.touched, ...r.incidents.map((i) => i.file)]);
    for (const file of exposed) {
      const f = get(file);
      f.exposure++;
      if (r.endedAt > f.lastAt) f.lastAt = r.endedAt;
    }
    for (const inc of r.incidents) {
      const w = weightOf(cfg, inc.signal, inc.units);
      if (w === 0) continue;
      const f = get(inc.file);
      f.raw += w;
      totalRaw += w;
      const tally = f.signals.get(inc.signal) ?? { count: 0, weight: 0 };
      tally.count++;
      tally.weight += w;
      f.signals.set(inc.signal, tally);
    }
  }

  const totalExposure = [...files.values()].reduce((n, f) => n + f.exposure, 0);
  const mu = totalExposure ? totalRaw / totalExposure : 0;
  const alpha = cfg.alpha;

  const scored: FileScore[] = [...files.entries()].map(([file, f]) => ({
    file,
    score: round((f.raw + alpha * mu) / (f.exposure + alpha)),
    raw: round(f.raw),
    exposure: f.exposure,
    signals: Object.fromEntries(
      [...f.signals.entries()]
        .sort((a, b) => b[1].weight - a[1].weight)
        .map(([id, t]) => [id, { count: t.count, weight: round(t.weight) }]),
    ),
    lastAt: f.lastAt,
    exists: existsSync(path.join(repoRoot, file)),
  }));
  scored.sort((a, b) => b.score - a.score || b.raw - a.raw || a.file.localeCompare(b.file));

  return { episodes: records.length, rfi: round(records.length ? totalRaw / records.length : 0), mu: round(mu), files: scored };
}
