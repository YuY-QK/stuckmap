import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Analysis } from '../analyze.js';
import { readNoteDates } from '../docs/writer.js';
import { scoreRecords, type CoreFileScore } from '../scoring/core.js';
import { renderTable } from '../util/table.js';

/**
 * `stuckmap compare` (docs/design.md §4.5): friction before vs. after a point in
 * time — typically when `stuckmap docs --write` added notes — so you can see
 * whether the notes actually helped.
 */
export interface Range {
  /** Inclusive ISO start (absent = beginning of time). */
  from?: string;
  /** Exclusive ISO end (absent = now). */
  to?: string;
}

export interface FileDelta {
  file: string;
  before?: Pick<CoreFileScore, 'score' | 'raw' | 'exposure'>;
  after?: Pick<CoreFileScore, 'score' | 'raw' | 'exposure'>;
  /** Percent change of the score (after vs. before); absent when either side is missing. */
  change?: number;
  /** Date stuckmap notes for this file were written, if any. */
  notedAt?: string;
}

export interface CompareReport {
  repo: string;
  before: Range & { episodes: number; rfi: number };
  after: Range & { episodes: number; rfi: number };
  rfiChange?: number;
  files: FileDelta[];
  /** Note dates found in AGENTS.md / CLAUDE.md files. */
  notes: Record<string, string>;
  warnings: string[];
}

const DAY = 86_400_000;

/** "2026-11-01..2026-11-15", "2026-11-01..", "..2026-11-15". Dates are UTC days; the end day is included. */
export function parseRange(value: string): Range {
  const m = /^\s*([^.]*)\.\.([^.]*)\s*$/.exec(value);
  if (!m) throw new Error(`Invalid range "${value}". Use START..END, e.g. 2026-11-01..2026-11-15 (either side may be empty).`);
  const toIso = (s: string, endOfDay: boolean): string | undefined => {
    if (!s.trim()) return undefined;
    const d = new Date(s.trim());
    if (Number.isNaN(d.getTime())) throw new Error(`Invalid date "${s}" in range "${value}".`);
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s.trim());
    return new Date(d.getTime() + (endOfDay && isDateOnly ? DAY : 0)).toISOString();
  };
  const from = toIso(m[1]!, false);
  const to = toIso(m[2]!, true);
  if (from && to && from >= to) throw new Error(`Range "${value}" ends before it starts.`);
  return { ...(from && { from }), ...(to && { to }) };
}

/** stuckmap note dates from every AGENTS.md / CLAUDE.md in the repo (root and nested). */
export function findNoteDates(a: Analysis): Map<string, string> {
  const candidates = new Set<string>(['AGENTS.md', 'CLAUDE.md']);
  for (const f of a.scope.tracked) if (/(^|\/)(AGENTS|CLAUDE)\.md$/.test(f)) candidates.add(f);
  // Untracked notes written by `docs --write` next to files that agents touched.
  for (const r of a.records) for (const f of r.touched) for (const name of ['AGENTS.md', 'CLAUDE.md']) candidates.add(path.posix.join(path.posix.dirname(f), name));

  const out = new Map<string, string>();
  for (const rel of candidates) {
    let text: string;
    try {
      text = readFileSync(path.join(a.repo.toplevel, rel), 'utf8');
    } catch {
      continue;
    }
    for (const [file, date] of readNoteDates(text)) {
      const prev = out.get(file);
      if (!prev || date > prev) out.set(file, date);
    }
  }
  return out;
}

export interface CompareOptions {
  before?: Range;
  after?: Range;
  /** Split date: before = the `days` before it, after = from it on. */
  split?: string;
  days?: number;
  top?: number;
  now?: Date;
}

function inRange(endedAt: string, r: Range): boolean {
  return (!r.from || endedAt >= r.from) && (!r.to || endedAt < r.to);
}

const pct = (before: number, after: number): number | undefined =>
  before > 0 ? Math.round(((after - before) / before) * 1000) / 10 : undefined;

export function buildCompare(a: Analysis, opts: CompareOptions = {}): CompareReport {
  const now = opts.now ?? new Date();
  const notes = findNoteDates(a);
  const warnings: string[] = [];

  let before = opts.before;
  let after = opts.after;
  if (!before || !after) {
    let split = opts.split;
    if (!split) {
      const latest = [...notes.values()].sort().pop();
      if (!latest) {
        throw new Error(
          'No stuckmap notes found in AGENTS.md / CLAUDE.md to compare around. Pass --split <date>, or --before A..B --after C..D.',
        );
      }
      split = latest;
    }
    const splitMs = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(split) ? `${split}T00:00:00Z` : split);
    if (Number.isNaN(splitMs)) throw new Error(`Invalid --split date "${split}".`);
    const sinceSplit = Math.max(DAY, now.getTime() - splitMs);
    const span = opts.days ? opts.days * DAY : Math.min(30 * DAY, sinceSplit);
    before ??= { from: new Date(splitMs - span).toISOString(), to: new Date(splitMs).toISOString() };
    after ??= { from: new Date(splitMs).toISOString(), to: new Date(Math.min(now.getTime() + 1000, splitMs + span)).toISOString() };
  }

  const b = a.records.filter((r) => inRange(r.endedAt, before!));
  const af = a.records.filter((r) => inRange(r.endedAt, after!));
  const sb = scoreRecords(b, a.config);
  const sa = scoreRecords(af, a.config);
  if (b.length < 5 || af.length < 5) {
    warnings.push(`Few episodes (${b.length} before, ${af.length} after): differences may be noise.`);
  }

  const beforeBy = new Map(sb.files.map((f) => [f.file, f]));
  const afterBy = new Map(sa.files.map((f) => [f.file, f]));
  const pick = (f: CoreFileScore | undefined) => (f ? { score: f.score, raw: f.raw, exposure: f.exposure } : undefined);

  // Files worth showing: the most stuck before, plus every file that got notes.
  const top = opts.top ?? 15;
  const chosen = new Set<string>(sb.files.filter((f) => f.raw > 0 && f.exposure >= a.config.minExposure).slice(0, top).map((f) => f.file));
  for (const file of notes.keys()) if (beforeBy.has(file) || afterBy.has(file)) chosen.add(file);

  const files: FileDelta[] = [...chosen].map((file) => {
    const bf = beforeBy.get(file);
    const afs = afterBy.get(file);
    const change = bf && afs ? pct(bf.score, afs.score) : undefined;
    const notedAt = notes.get(file);
    return {
      file,
      ...(pick(bf) && { before: pick(bf) }),
      ...(pick(afs) && { after: pick(afs) }),
      ...(change !== undefined && { change }),
      ...(notedAt && { notedAt }),
    };
  });
  files.sort((x, y) => (y.before?.score ?? 0) - (x.before?.score ?? 0) || x.file.localeCompare(y.file));

  const rfiChange = pct(sb.rfi, sa.rfi);
  return {
    repo: a.repo.id,
    before: { ...before, episodes: sb.episodes, rfi: sb.rfi },
    after: { ...after, episodes: sa.episodes, rfi: sa.rfi },
    ...(rfiChange !== undefined && { rfiChange }),
    files,
    notes: Object.fromEntries(notes),
    warnings,
  };
}

const day = (iso?: string) => (iso ? iso.slice(0, 10) : '…');
const lastDay = (iso?: string) => (iso ? new Date(Date.parse(iso) - 1).toISOString().slice(0, 10) : 'now');
const signed = (n?: number) => (n === undefined ? '—' : `${n > 0 ? '+' : ''}${n}%`);

export function formatCompare(r: CompareReport): string {
  const out = [
    `stuckmap compare · ${r.repo}`,
    `before: ${day(r.before.from)} → ${lastDay(r.before.to)} (${r.before.episodes} episodes)   after: ${day(r.after.from)} → ${lastDay(r.after.to)} (${r.after.episodes} episodes)`,
    '',
  ];
  const rows: string[][] = [['RFI (whole repo)', r.before.rfi.toFixed(2), r.after.rfi.toFixed(2), signed(r.rfiChange), '']];
  for (const f of r.files) {
    rows.push([
      f.file,
      f.before ? f.before.score.toFixed(1) : '—',
      f.after ? f.after.score.toFixed(1) : '—',
      signed(f.change),
      f.notedAt ? `← notes added ${f.notedAt}` : '',
    ]);
  }
  out.push(renderTable(['', 'Before', 'After', 'Change', ''], rows, [1, 2, 3]));
  for (const w of r.warnings) out.push('', `⚠ ${w}`);
  if (r.files.some((f) => f.notedAt) && r.rfiChange !== undefined) {
    const noted = r.files.filter((f) => f.notedAt && f.change !== undefined);
    if (noted.length) {
      const avg = Math.round((noted.reduce((n, f) => n + f.change!, 0) / noted.length) * 10) / 10;
      out.push('', `Files with stuckmap notes changed by ${signed(avg)} on average; the whole repo by ${signed(r.rfiChange)}.`);
    }
  }
  return out.join('\n');
}
