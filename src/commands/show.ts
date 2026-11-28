import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Analysis } from '../analyze.js';
import { score, weightOf, type FileScore } from '../scoring/score.js';
import { SIGNAL_LABELS, type Evidence, type SignalId } from '../signals/types.js';

export interface ShowIncident {
  t: string;
  signal: SignalId;
  weight: number;
  sessionId: string;
  prompt?: string;
  evidence: Evidence[];
}

export interface ShowReport {
  file: string;
  summary?: FileScore;
  incidents: ShowIncident[];
}

/** Accept a path relative to cwd, absolute, or repo-relative. */
export function resolveFileArg(a: Analysis, arg: string, cwd = process.cwd()): string {
  const abs = path.resolve(cwd, arg);
  if (path.isAbsolute(arg) || existsSync(abs)) {
    const rel = a.scope.relative(abs, cwd);
    if (rel) return rel;
  }
  return arg.replace(/^\.\//, '').split(path.sep).join('/');
}

export function buildShowReport(a: Analysis, file: string): ShowReport {
  const summary = score(a.records, a.config, a.repo.toplevel).files.find((f) => f.file === file);
  const incidents: ShowIncident[] = [];
  for (const r of a.records) {
    for (const inc of r.incidents) {
      if (inc.file !== file) continue;
      const weight = weightOf(a.config, inc.signal, inc.units);
      if (weight === 0) continue;
      incidents.push({
        t: inc.t,
        signal: inc.signal,
        weight: Math.round(weight * 100) / 100,
        sessionId: r.sessionId,
        ...(r.prompt !== undefined && { prompt: r.prompt }),
        evidence: inc.evidence,
      });
    }
  }
  incidents.sort((x, y) => (x.t < y.t ? -1 : x.t > y.t ? 1 : 0));
  return { file, ...(summary && { summary }), incidents };
}

function indent(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((l) => prefix + l)
    .join('\n');
}

export function formatShow(report: ShowReport, opts: { limit?: number } = {}): string {
  const out: string[] = [`stuckmap show · ${report.file}`];
  const s = report.summary;
  if (!s) {
    out.push('', 'No agent activity recorded for this file in this time window.');
    return out.join('\n');
  }
  out.push(`Score ${s.score.toFixed(1)} · friction ${s.raw} over ${s.exposure} episode(s)${s.exists ? '' : ' · file no longer exists'}`);
  const breakdown = Object.entries(s.signals).map(([id, t]) => `${SIGNAL_LABELS[id as SignalId]} ×${t!.count} (+${t!.weight})`);
  if (breakdown.length) out.push(breakdown.join(' · '));
  out.push('');

  if (report.incidents.length === 0) {
    out.push('No stuck signals for this file.');
    return out.join('\n');
  }
  const limit = opts.limit ?? 50;
  const shown = report.incidents.slice(-limit);
  if (shown.length < report.incidents.length) out.push(`(showing the latest ${limit} of ${report.incidents.length} incidents)`, '');
  for (const inc of shown) {
    const when = inc.t ? inc.t.replace('T', ' ').slice(0, 16) : '—';
    out.push(`${when}  ${SIGNAL_LABELS[inc.signal]} (+${inc.weight})  session ${inc.sessionId.slice(0, 8)}`);
    if (inc.prompt) out.push(indent(`task: ${inc.prompt.split('\n')[0]}`, '    '));
    for (const e of inc.evidence) out.push(indent(`${e.kind}: ${e.text}`, '    '));
    out.push('');
  }
  return out.join('\n').trimEnd();
}
