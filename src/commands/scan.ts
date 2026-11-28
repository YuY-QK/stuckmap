import type { Analysis } from '../analyze.js';
import { ADAPTER_NAMES } from '../adapters/index.js';
import { score, type FileScore, type ScoreResult } from '../scoring/score.js';
import { SIGNAL_LABELS, type SignalId } from '../signals/types.js';
import { renderTable } from '../util/table.js';
import { day } from '../util/time.js';

export interface ScanReport {
  repo: string;
  since?: string;
  episodes: number;
  fromCache: number;
  agents: Analysis['agents'];
  rfi: number;
  mu: number;
  minExposure: number;
  files: FileScore[];
}

export function buildScanReport(a: Analysis): ScanReport {
  const result: ScoreResult = score(a.records, a.config, a.repo.toplevel);
  return {
    repo: a.repo.id,
    ...(a.since && { since: a.since }),
    episodes: result.episodes,
    fromCache: a.fromCache,
    agents: a.agents,
    rfi: result.rfi,
    mu: result.mu,
    minExposure: a.config.minExposure,
    files: result.files,
  };
}

/** Files shown in the ranking: some friction, and touched in enough episodes to trust the score. */
export function rankedFiles(report: ScanReport, opts: { all?: boolean; top?: number } = {}): FileScore[] {
  const ranked = report.files.filter((f) => f.raw > 0 && (opts.all || f.exposure >= report.minExposure));
  return opts.top ? ranked.slice(0, opts.top) : ranked;
}

export function topSignals(f: FileScore, n = 2): string {
  return Object.entries(f.signals)
    .slice(0, n)
    .map(([id, t]) => `${SIGNAL_LABELS[id as SignalId]} ×${t!.count}`)
    .join(', ');
}

function header(report: ScanReport): string {
  const window = report.since ? `since ${day(report.since)}` : 'all time';
  const parts = Object.entries(report.agents).map(([k, n]) => `${ADAPTER_NAMES[k as keyof typeof ADAPTER_NAMES] ?? k} ${n}`);
  const cached = report.fromCache ? `, ${report.fromCache} from history cache` : '';
  return `stuckmap scan · ${report.repo} · ${window} · ${report.episodes} episodes (${parts.join(', ') || 'none'}${cached})`;
}

export function formatScan(report: ScanReport, opts: { all?: boolean; top?: number } = {}): string {
  const out = [header(report), `Repo Friction Index (RFI): ${report.rfi.toFixed(2)}`, ''];
  const rows = rankedFiles(report, opts);

  if (report.episodes === 0) {
    out.push('No agent episodes found for this repository in this time window.');
    out.push('Try `stuckmap sources --all-repos` to see which repositories your agents worked in.');
    return out.join('\n');
  }
  if (rows.length === 0) {
    const hidden = report.files.filter((f) => f.raw > 0).length;
    out.push(
      hidden
        ? `No file reaches ${report.minExposure} episodes yet; ${hidden} file(s) have friction. Use --all to list them.`
        : 'No stuck signals found. Your agents are having a good time here. 🎉',
    );
    return out.join('\n');
  }

  out.push(
    renderTable(
      ['#', 'File', 'Score', 'Episodes', 'Top signals'],
      rows.map((f, i) => [String(i + 1), f.exists ? f.file : `${f.file} (missing)`, f.score.toFixed(1), String(f.exposure), topSignals(f)]),
      [0, 2, 3],
    ),
  );
  out.push('');
  out.push('Score = friction per episode that touched the file, smoothed toward the repo average.');
  out.push(`Next: stuckmap show ${rows[0]!.file}`);
  return out.join('\n');
}
