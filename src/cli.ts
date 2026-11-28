import cac from 'cac';
import { analyze, type AnalyzeOptions } from './analyze.js';
import { buildReportData, formatReportSummary, openFile, renderReport, writeReport } from './commands/report.js';
import { buildScanReport, formatScan, rankedFiles } from './commands/scan.js';
import { buildShowReport, formatShow, resolveFileArg } from './commands/show.js';
import { collectSources, formatSources } from './commands/sources.js';
import { VERSION } from './version.js';

type Opts = Record<string, unknown>;
const cli = cac('stuckmap');

function list(value: unknown): string[] | undefined {
  if (value === undefined || value === true) return undefined;
  const items = String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length ? items : undefined;
}

function positiveInt(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`--${name} must be a positive integer`);
  return n;
}

function analyzeOptions(o: Opts): AnalyzeOptions {
  const agents = list(o.agent);
  return {
    ...(typeof o.repo === 'string' && { repo: o.repo }),
    ...(typeof o.home === 'string' && { home: o.home }),
    ...(o.since !== undefined && { since: String(o.since) }),
    ...(agents && { agents }),
    ...(typeof o.config === 'string' && { configPath: o.config }),
    ...(o.cache === false && { cache: false }),
  };
}

const print = (text: string) => process.stdout.write(`${text}\n`);
const printJson = (value: unknown) => print(JSON.stringify(value, null, 2));

function common<T extends ReturnType<typeof cli.command>>(cmd: T): T {
  return cmd
    .option('--since <when>', 'Time window: 30d, 2w, 2026-11-01, or "all" (default: 90d)')
    .option('--agent <list>', 'Comma-separated agents to read (claude-code)')
    .option('--repo <dir>', 'Analyze the repository containing <dir> (default: cwd)')
    .option('--config <file>', 'Config file (default: <repo>/stuckmap.config.json)')
    .option('--no-cache', 'Do not read or update the local history cache')
    .option('--home <dir>', 'Read agent logs from another home directory')
    .option('--json', 'Machine-readable output') as T;
}

async function runScan(o: Opts): Promise<void> {
  const report = buildScanReport(await analyze(analyzeOptions(o)));
  const top = positiveInt(o.top, 'top') ?? 20;
  if (o.json) {
    printJson({ ...report, files: o.all ? report.files : rankedFiles(report, { top }) });
  } else {
    print(formatScan(report, { top, all: Boolean(o.all) }));
  }
}

common(cli.command('scan', 'Rank the files where agents got stuck (default command)'))
  .option('--top <n>', 'How many files to list (default: 20)')
  .option('--all', 'Include files touched in fewer than minExposure episodes')
  .action(runScan);

common(cli.command('show <file>', 'Show every stuck incident recorded for one file'))
  .option('--limit <n>', 'Show at most the latest <n> incidents (default: 50)')
  .action(async (file: string, o: Opts) => {
    const analysis = await analyze(analyzeOptions(o));
    const report = buildShowReport(analysis, resolveFileArg(analysis, file));
    const limit = positiveInt(o.limit, 'limit');
    if (o.json) printJson(report);
    else print(formatShow(report, limit ? { limit } : {}));
  });

common(cli.command('report', 'Write an offline HTML heatmap report'))
  .option('-o, --out <file>', 'Output file (default: stuckmap.html)')
  .option('--open', 'Open the report in the default browser')
  .option('--no-excerpts', 'Leave out evidence text and prompts')
  .action(async (o: Opts) => {
    const analysis = await analyze(analyzeOptions(o));
    const data = buildReportData(analysis, { excerpts: o.excerpts !== false });
    if (o.json) {
      printJson(data);
      return;
    }
    const html = await renderReport(data);
    const out = writeReport(typeof o.out === 'string' ? o.out : 'stuckmap.html', html);
    print(formatReportSummary(out, data, Buffer.byteLength(html)));
    if (o.open) openFile(out);
  });

cli
  .command('sources', 'List detected agent logs and the sessions that belong to this repo')
  .option('--since <when>', 'Only sessions active since e.g. 30d, 2w, 2026-11-01')
  .option('--agent <list>', 'Comma-separated agents to read (claude-code)')
  .option('--repo <dir>', 'Report on the repository containing <dir> (default: cwd)')
  .option('--all-repos', 'List every repository found in the logs')
  .option('--home <dir>', 'Read logs from another home directory')
  .option('--json', 'Machine-readable output')
  .action(async (o: Opts) => {
    const agents = list(o.agent);
    const report = await collectSources({
      ...(typeof o.repo === 'string' && { repo: o.repo }),
      ...(typeof o.home === 'string' && { home: o.home }),
      ...(o.since !== undefined && { since: String(o.since) }),
      ...(agents && { agents }),
    });
    if (o.json) printJson(report);
    else print(formatSources(report, { allRepos: Boolean(o.allRepos) }));
  });

common(cli.command('', 'Same as `scan`'))
  .option('--top <n>', 'How many files to list (default: 20)')
  .option('--all', 'Include files touched in fewer than minExposure episodes')
  .action(runScan);

cli.help();
cli.version(VERSION);

async function main(): Promise<void> {
  try {
    cli.parse(process.argv, { run: false });
    await cli.runMatchedCommand();
  } catch (err) {
    process.stderr.write(`stuckmap: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}

void main();
