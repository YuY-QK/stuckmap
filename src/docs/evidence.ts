import type { Analysis } from '../analyze.js';
import { rankedFiles, type ScanReport } from '../commands/scan.js';
import { weightOf } from '../scoring/score.js';
import { SIGNAL_LABELS, type Evidence, type SignalId } from '../signals/types.js';

/**
 * Evidence packs for `stuckmap docs` (docs/design.md §4.4): for each of the
 * most-stuck files, a handful of concrete incidents — what the agent was asked,
 * what failed, what the human said. All text is already redacted.
 */
export interface EvidenceItem {
  /** Global id cited by the model, e.g. "E3". */
  id: string;
  signal: SignalId;
  label: string;
  weight: number;
  t: string;
  task?: string;
  evidence: Evidence[];
}

export interface EvidencePack {
  file: string;
  score: number;
  raw: number;
  exposure: number;
  items: EvidenceItem[];
}

export const MAX_ITEMS_PER_FILE = 8;

export function buildEvidencePacks(a: Analysis, report: ScanReport, top: number): EvidencePack[] {
  const files = rankedFiles(report, { top });
  let next = 1;
  return files.map((f) => {
    const candidates: Omit<EvidenceItem, 'id'>[] = [];
    for (const r of a.records) {
      for (const inc of r.incidents) {
        if (inc.file !== f.file) continue;
        const weight = weightOf(a.config, inc.signal, inc.units);
        if (weight === 0) continue;
        candidates.push({
          signal: inc.signal,
          label: SIGNAL_LABELS[inc.signal],
          weight: Math.round(weight * 100) / 100,
          t: inc.t,
          ...(r.prompt && { task: r.prompt }),
          evidence: inc.evidence,
        });
      }
    }
    // Heaviest first, then most recent; skip near-duplicates so the pack shows variety.
    candidates.sort((x, y) => y.weight - x.weight || (x.t < y.t ? 1 : -1));
    const seen = new Set<string>();
    const picked: EvidenceItem[] = [];
    for (const c of candidates) {
      const key = `${c.signal}|${c.evidence.map((e) => e.text.slice(0, 80)).join('|')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push({ id: `E${next++}`, ...c });
      if (picked.length >= MAX_ITEMS_PER_FILE) break;
    }
    picked.sort((x, y) => (x.t < y.t ? -1 : 1));
    return { file: f.file, score: f.score, raw: f.raw, exposure: f.exposure, items: picked };
  });
}
