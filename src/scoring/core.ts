import type { SignalId } from '../signals/types.js';

/**
 * Pure scoring math (docs/design.md §2.3), shared by the CLI and the browser
 * report so both always agree. No Node imports here.
 *
 *   raw(f)      = Σ weight(signal) × units          over f's incidents
 *   exposure(f) = episodes that touched f
 *   score(f)    = (raw + α·μ) / (exposure + α)      μ = repo-wide friction per touch
 */
export interface ScoreParams {
  weights: Record<SignalId, number>;
  disable: readonly SignalId[];
  alpha: number;
}

export interface ScorableRecord {
  endedAt: string;
  touched: readonly string[];
  incidents: ReadonlyArray<{ signal: SignalId; file: string; units: number }>;
}

export interface SignalTally {
  count: number;
  weight: number;
}

export interface CoreFileScore {
  file: string;
  score: number;
  raw: number;
  exposure: number;
  signals: Partial<Record<SignalId, SignalTally>>;
  lastAt: string;
}

export interface CoreScoreResult {
  episodes: number;
  /** Repo Friction Index: average friction per episode. */
  rfi: number;
  /** Repo-wide friction per file touch, the prior in the Bayesian average. */
  mu: number;
  files: CoreFileScore[];
}

export const round = (n: number): number => Math.round(n * 100) / 100;

export function weightOf(p: Pick<ScoreParams, 'weights' | 'disable'>, signal: SignalId, units: number): number {
  return p.disable.includes(signal) ? 0 : (p.weights[signal] ?? 0) * units;
}

export function scoreRecords(records: readonly ScorableRecord[], p: ScoreParams): CoreScoreResult {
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
      const w = weightOf(p, inc.signal, inc.units);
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

  let totalExposure = 0;
  for (const f of files.values()) totalExposure += f.exposure;
  const mu = totalExposure ? totalRaw / totalExposure : 0;

  const scored: CoreFileScore[] = [...files.entries()].map(([file, f]) => ({
    file,
    score: round((f.raw + p.alpha * mu) / (f.exposure + p.alpha)),
    raw: round(f.raw),
    exposure: f.exposure,
    signals: Object.fromEntries(
      [...f.signals.entries()]
        .sort((a, b) => b[1].weight - a[1].weight)
        .map(([id, t]) => [id, { count: t.count, weight: round(t.weight) }]),
    ),
    lastAt: f.lastAt,
  }));
  scored.sort((a, b) => b.score - a.score || b.raw - a.raw || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));

  return { episodes: records.length, rfi: round(records.length ? totalRaw / records.length : 0), mu: round(mu), files: scored };
}
