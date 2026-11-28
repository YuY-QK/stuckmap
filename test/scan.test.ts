import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/analyze.js';
import { claudeCode } from '../src/adapters/claude-code.js';
import { buildEpisodes } from '../src/core/episodes.js';
import { buildScanReport, formatScan, rankedFiles } from '../src/commands/scan.js';
import { buildShowReport, formatShow } from '../src/commands/show.js';
import { setupClaudeHome } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function friction() {
  const env = setupClaudeHome('friction');
  const run = (extra: Parameters<typeof analyze>[0] = {}) =>
    analyze({ home: env.home, repo: env.repo, since: 'all', cacheDir: env.cacheDir, ...extra });
  return { env, run };
}

describe('episodes (friction fixture)', () => {
  it('splits sessions at human prompts and links the next prompt', async () => {
    const env = setupClaudeHome('friction');
    const { sessions } = await claudeCode.load(await claudeCode.discover({ home: env.home }));
    const eps = buildEpisodes(sessions.find((s) => s.id === 'sess-f')!);
    expect(eps.map((e) => e.prompt)).toEqual([
      'Fix the proration rounding bug',
      '不对，金额要用整数分来算，不要用浮点',
      '算了，换个思路',
      'ok, just read the README for now',
    ]);
    expect(eps.map((e) => e.calls.length)).toEqual([8, 8, 2, 3]);
    expect(eps[0]!.nextPrompt).toBe(eps[1]!.prompt);
    expect(eps[2]!.interruptedAfter).toBe(2);
    expect(eps.map((e) => e.isLastInSession)).toEqual([false, false, false, true]);
  });
});

describe('scan (friction fixture)', () => {
  it('finds every planted incident', async () => {
    const { run } = friction();
    const a = await run({ cache: false });
    const incidents = a.records
      .flatMap((r) => r.incidents)
      .map((i) => `${i.signal} ${i.file} ${i.units}`)
      .sort();
    expect(incidents).toEqual(
      [
        'edit_miss src/billing.ts 1',
        'edit_thrash src/billing.ts 1',
        'edit_revert src/billing.ts 1',
        'shell_fail test/billing.test.ts 1',
        'shell_fail src/money.ts 1',
        'shell_fail test/billing.test.ts 1.5',
        'shell_fail src/money.ts 1.5',
        'human_correction src/billing.ts 1',
        'search_flail src/money.ts 1',
        'permission_denied src/auth.ts 1',
        'abandon src/money.ts 1',
        'human_correction src/ui/theme.ts 1',
      ].sort(),
    );
  });

  it('scores with exposure normalization', async () => {
    const { env, run } = friction();
    const report = buildScanReport(await run({ cache: false }));
    expect(report).toMatchObject({ repo: env.repo, episodes: 9, rfi: 3.78, mu: 2.83, fromCache: 0 });

    const byFile = Object.fromEntries(report.files.map((f) => [f.file, f]));
    expect(byFile['src/billing.ts']).toMatchObject({ raw: 13, exposure: 5, score: 2.69, exists: true });
    expect(byFile['src/money.ts']).toMatchObject({ raw: 8, exposure: 2, score: 3.3 });
    expect(byFile['src/auth.ts']).toMatchObject({ raw: 3, exposure: 1, exists: false });
    expect(byFile['node_modules/left-pad/index.js']).toBeUndefined();
    expect(byFile.src).toBeUndefined(); // Grep on a directory is not a file

    // billing.ts has the most friction, but three calm episodes pull its score down.
    expect(rankedFiles(report).map((f) => f.file)).toEqual(['src/money.ts', 'src/ui/theme.ts', 'src/billing.ts']);
    expect(rankedFiles(report, { all: true }).map((f) => f.file)).toContain('src/auth.ts');
  });

  it('applies config weights and disabled signals from stuckmap.config.json', async () => {
    const { env, run } = friction();
    writeFileSync(
      path.join(env.repo, 'stuckmap.config.json'),
      JSON.stringify({ weights: { human_correction: 0 }, disable: ['shell_fail'], minExposure: 1 }),
    );
    const report = buildScanReport(await run({ cache: false }));
    const billing = report.files.find((f) => f.file === 'src/billing.ts')!;
    expect(billing.raw).toBe(8);
    expect(billing.signals.human_correction).toBeUndefined();
    expect(report.files.find((f) => f.file === 'test/billing.test.ts')?.raw).toBe(0);
    expect(rankedFiles(report).map((f) => f.file)).toContain('src/auth.ts');
  });

  it('formats the ranking table', async () => {
    const { run } = friction();
    const text = formatScan(buildScanReport(await run({ cache: false })));
    expect(text).toContain('Repo Friction Index (RFI): 3.78');
    expect(text).toMatch(/1\s+src\/money\.ts\s+3\.3\s+2\s+command failed ×2, abandoned ×1/);
    expect(text).toContain('Next: stuckmap show src/money.ts');
  });

  it('explains an empty window', async () => {
    const { run } = friction();
    const text = formatScan(buildScanReport(await run({ cache: false, since: '2030-01-01' })));
    expect(text).toContain('No agent episodes found');
  });
});

describe('show', () => {
  it('lists incidents with evidence in time order', async () => {
    const { run } = friction();
    const a = await run({ cache: false });
    const report = buildShowReport(a, 'src/billing.ts');
    expect(report.incidents.map((i) => i.signal)).toEqual(['edit_miss', 'edit_thrash', 'edit_revert', 'human_correction']);
    const text = formatShow(report);
    expect(text).toContain('Score 2.7 · friction 13 over 5 episode(s)');
    expect(text).toContain('human: 不对，金额要用整数分来算');
    expect(text).toContain('task: Fix the proration rounding bug');
  });

  it('handles files with no activity', async () => {
    const { run } = friction();
    expect(formatShow(buildShowReport(await run({ cache: false }), 'nope.ts'))).toContain('No agent activity');
  });
});

describe('history cache', () => {
  it('keeps episodes after their logs are deleted', async () => {
    const { env, run } = friction();
    const first = await run();
    expect(first.records).toHaveLength(9);
    expect(first.fromCache).toBe(0);

    rmSync(path.join(env.home, '.claude', 'projects', '-REPO', 'sess-f.jsonl'));
    const second = await run();
    expect(second.records).toHaveLength(9);
    expect(second.fromCache).toBe(4);
    expect(buildScanReport(second).rfi).toBe(3.78);

    const third = await run({ cache: false });
    expect(third.records).toHaveLength(5);
  });

  it('never writes when --no-cache is used', async () => {
    const { run, env } = friction();
    await run({ cache: false });
    expect(() => readdirSync(env.cacheDir)).toThrow();
  });
});

describe('privacy', () => {
  it('does not leak secrets from logs into the cache or any output', async () => {
    const env = setupClaudeHome('friction');
    const secret = `sk-ant-api03-${'Qw3rTy9Zx'.repeat(4)}`;
    const email = 'someone@example.org';
    const log = path.join(env.home, '.claude', 'projects', '-REPO', 'sess-f.jsonl');
    const text = readFileSync(log, 'utf8').replace(
      'AssertionError: expected 33 to be 33.33',
      `AssertionError: ANTHROPIC_API_KEY=${secret} contact ${email}`,
    );
    writeFileSync(log, text.replace('不对，金额要用整数分来算', `不对，key 是 ${secret}`));

    const a = await analyze({ home: env.home, repo: env.repo, since: 'all', cacheDir: env.cacheDir });
    const outputs = [
      JSON.stringify(buildScanReport(a)),
      formatShow(buildShowReport(a, 'src/money.ts')),
      formatShow(buildShowReport(a, 'src/billing.ts')),
      JSON.stringify(buildShowReport(a, 'src/money.ts')),
    ];
    const cacheFiles = readdirSync(env.cacheDir, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => readFileSync(path.join(d.parentPath, d.name), 'utf8'));
    expect(cacheFiles.length).toBeGreaterThan(0);
    for (const out of [...outputs, ...cacheFiles]) {
      expect(out).not.toContain(secret);
      expect(out).not.toContain(email);
    }
    expect(outputs[1]).toContain('‹redacted›');
  });
});

describe('cli', () => {
  const cli = (env: ReturnType<typeof setupClaudeHome>, ...args: string[]) =>
    execFileSync(process.execPath, ['--import', 'tsx', path.join(ROOT, 'src', 'cli.ts'), ...args, '--home', env.home, '--repo', env.repo], {
      encoding: 'utf8',
      cwd: ROOT,
      env: { ...process.env, STUCKMAP_CACHE_DIR: env.cacheDir },
    });

  it('runs scan by default and supports --json / --top', () => {
    const env = setupClaudeHome('friction');
    expect(cli(env, '--since', 'all')).toContain('stuckmap scan');
    const json = JSON.parse(cli(env, 'scan', '--since', 'all', '--json', '--top', '1'));
    expect(json.files.map((f: { file: string }) => f.file)).toEqual(['src/money.ts']);
  });

  it('show accepts repo-relative paths', () => {
    const env = setupClaudeHome('friction');
    expect(cli(env, 'show', 'src/money.ts', '--since', 'all')).toContain('search flail');
  });

  it('fails clearly outside a repository', () => {
    const env = setupClaudeHome('friction');
    expect(() =>
      execFileSync(process.execPath, ['--import', 'tsx', path.join(ROOT, 'src', 'cli.ts'), 'scan', '--repo', env.other, '--home', env.home], {
        encoding: 'utf8',
        cwd: ROOT,
        stdio: 'pipe',
      }),
    ).toThrow(/Not inside a git repository/);
  });
});
