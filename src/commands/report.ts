import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Analysis } from '../analyze.js';
import { ADAPTER_NAMES } from '../adapters/index.js';
import { redact } from '../privacy/redact.js';
import { EVIDENCE_KINDS, REPORT_DATA_VERSION, toSec, type CEpisode, type ReportData } from '../report/data.js';
import { renderHtml } from '../report/template.js';
import { SIGNAL_IDS, SIGNAL_LABELS } from '../signals/types.js';
import { VERSION } from '../version.js';

export interface ReportOptions {
  /** Embed evidence excerpts and prompts (default true). */
  excerpts?: boolean;
  /** Evidence is kept for at most this many most-recent incidents per file. */
  evidencePerFile?: number;
  now?: Date;
}

const MAX_LOC_BYTES = 5 * 1024 * 1024;

function countLines(file: string): number {
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > MAX_LOC_BYTES) return 0;
    const text = readFileSync(file, 'utf8');
    if (!text) return 0;
    let n = 0;
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
    return text.endsWith('\n') ? n : n + 1;
  } catch {
    return 0;
  }
}

export function buildReportData(a: Analysis, opts: ReportOptions = {}): ReportData {
  const excerpts = opts.excerpts !== false;
  const evidencePerFile = opts.evidencePerFile ?? 40;

  const fileIndex = new Map<string, number>();
  const files: ReportData['files'] = [];
  const fileId = (p: string) => {
    let i = fileIndex.get(p);
    if (i === undefined) {
      i = files.length;
      fileIndex.set(p, i);
      const abs = path.join(a.repo.toplevel, p);
      const exists = existsSync(abs);
      files.push({ p, loc: exists ? countLines(abs) : 0, exists });
    }
    return i;
  };

  const textIndex = new Map<string, number>();
  const texts: string[] = [];
  const textId = (s: string) => {
    let i = textIndex.get(s);
    if (i === undefined) {
      i = texts.length;
      textIndex.set(s, i);
      texts.push(s);
    }
    return i;
  };

  const agents = [...new Set(a.records.map((r) => r.agent))];
  const signalIdx = new Map(SIGNAL_IDS.map((s, i) => [s, i]));
  const kindIdx = new Map(EVIDENCE_KINDS.map((k, i) => [k, i]));

  // Keep evidence only for each file's most recent incidents.
  const keepEvidence = new Set<string>();
  if (excerpts) {
    const perFile = new Map<string, Array<{ key: string; t: string }>>();
    a.records.forEach((r, ri) =>
      r.incidents.forEach((inc, ii) => {
        const list = perFile.get(inc.file) ?? [];
        list.push({ key: `${ri}:${ii}`, t: inc.t });
        perFile.set(inc.file, list);
      }),
    );
    for (const list of perFile.values()) {
      list.sort((x, y) => (x.t < y.t ? 1 : x.t > y.t ? -1 : 0));
      for (const { key } of list.slice(0, evidencePerFile)) keepEvidence.add(key);
    }
  }

  const episodes: CEpisode[] = a.records.map((r, ri) => [
    agents.indexOf(r.agent),
    toSec(r.startedAt),
    toSec(r.endedAt),
    excerpts && r.prompt ? textId(r.prompt) : -1,
    r.touched.map(fileId),
    r.incidents.map((inc, ii) => [
      signalIdx.get(inc.signal)!,
      fileId(inc.file),
      inc.units,
      toSec(inc.t),
      keepEvidence.has(`${ri}:${ii}`) ? inc.evidence.map((e) => [kindIdx.get(e.kind) ?? 4, textId(e.text)] as [number, number]) : [],
    ]),
  ]);

  return {
    v: REPORT_DATA_VERSION,
    generatedAt: (opts.now ?? new Date()).toISOString(),
    version: VERSION,
    repo: redact(a.repo.id),
    repoName: path.basename(a.repo.id),
    ...(a.since && { since: a.since }),
    excerpts,
    params: {
      weights: a.config.weights,
      disable: a.config.disable,
      alpha: a.config.alpha,
      minExposure: a.config.minExposure,
    },
    agents,
    agentNames: agents.map((k) => ADAPTER_NAMES[k] ?? k),
    signals: [...SIGNAL_IDS],
    signalLabels: SIGNAL_IDS.map((s) => SIGNAL_LABELS[s]),
    evidenceKinds: [...EVIDENCE_KINDS],
    files,
    texts,
    episodes,
  };
}

let appBundle: string | undefined;

/** The browser app: prebuilt next to dist/cli.js, or bundled on the fly when running from source. */
export async function loadAppBundle(): Promise<string> {
  if (appBundle) return appBundle;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const prebuilt = path.join(here, 'report-app.js');
  if (existsSync(prebuilt)) {
    appBundle = readFileSync(prebuilt, 'utf8');
    return appBundle;
  }
  const entry = path.join(here, '..', 'report', 'app.ts');
  let esbuild: typeof import('esbuild');
  try {
    esbuild = await import('esbuild');
  } catch {
    throw new Error('The report app is missing from this build (expected report-app.js next to cli.js).');
  }
  const out = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    minify: true,
    write: false,
    legalComments: 'none',
  });
  appBundle = out.outputFiles[0]!.text;
  return appBundle;
}

export async function renderReport(data: ReportData): Promise<string> {
  return renderHtml(data, await loadAppBundle());
}

export function writeReport(file: string, html: string): string {
  const out = path.resolve(file);
  writeFileSync(out, html);
  return out;
}

/** Open a file with the platform's default handler. Best effort; never throws. */
export function openFile(file: string): void {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [file]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', file]]
        : ['xdg-open', [file]];
  try {
    const child = spawn(cmd, args as string[], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch {
    // no opener available
  }
}

export function formatReportSummary(out: string, data: ReportData, bytes: number): string {
  const kb = (bytes / 1024).toFixed(0);
  return [
    `stuckmap report · ${data.repoName} · ${data.episodes.length} episodes · ${data.files.length} files`,
    `Wrote ${out} (${kb} KB, works offline${data.excerpts ? '' : ', no excerpts'})`,
  ].join('\n');
}
