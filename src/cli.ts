import cac from 'cac';
import { collectSources, formatSources } from './commands/sources.js';
import { VERSION } from './version.js';

const cli = cac('stuckmap');

function list(value: unknown): string[] | undefined {
  if (value === undefined || value === true) return undefined;
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function runSources(options: Record<string, unknown>): Promise<void> {
  const report = await collectSources({
    ...(typeof options.repo === 'string' && { repo: options.repo }),
    ...(typeof options.home === 'string' && { home: options.home }),
    ...(options.since !== undefined && { since: String(options.since) }),
    ...(list(options.agent) && { agents: list(options.agent)! }),
  });
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatSources(report, { allRepos: Boolean(options.allRepos) })}\n`);
  }
}

const sourcesOptions = (cmd: ReturnType<typeof cli.command>) =>
  cmd
    .option('--since <when>', 'Only sessions active since e.g. 30d, 2w, 2026-11-01')
    .option('--agent <list>', 'Comma-separated agents to read (claude-code)')
    .option('--repo <dir>', 'Report on the repository containing <dir> (default: cwd)')
    .option('--all-repos', 'List every repository found in the logs')
    .option('--home <dir>', 'Read logs from another home directory')
    .option('--json', 'Machine-readable output');

sourcesOptions(cli.command('sources', 'List detected agent logs and the sessions that belong to this repo')).action(
  runSources,
);

// Until `scan` exists (M1), the bare command shows sources.
sourcesOptions(cli.command('', 'Same as `sources` for now; will become `scan`')).action(runSources);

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
