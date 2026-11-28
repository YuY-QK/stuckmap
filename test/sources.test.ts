import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { collectSources, formatSources } from '../src/commands/sources.js';
import { parseSince } from '../src/util/time.js';
import { setupClaudeHome } from './helpers.js';

let env: ReturnType<typeof setupClaudeHome>;
beforeAll(() => {
  env = setupClaudeHome();
});

describe('collectSources', () => {
  it('attributes sessions and episodes to the current repository', async () => {
    const report = await collectSources({ home: env.home, repo: path.join(env.repo, 'sub') });
    expect(report.repo?.id).toBe(env.repo);
    const cc = report.agents[0]!;
    expect(cc).toMatchObject({
      agent: 'claude-code',
      files: 4,
      sessions: 2,
      subagentSessions: 1,
      repoSessions: 1,
      repoEpisodes: 2,
      malformedLines: 1,
      firstAt: '2026-10-01T09:00:00.000Z',
      lastAt: '2026-11-20T10:10:01.000Z',
    });
    expect(report.repos).toEqual([
      { id: env.repo, sessions: 1, episodes: 2, agents: ['claude-code'], lastAt: '2026-11-20T10:10:01.000Z' },
    ]);
  });

  it('filters by --since', async () => {
    const report = await collectSources({ home: env.home, repo: env.repo, since: '2026-11-01' });
    expect(report.agents[0]!.sessions).toBe(1);
  });

  it('rejects unknown agents', async () => {
    await expect(collectSources({ home: env.home, agents: ['cursor'] })).rejects.toThrow(/not-yet-supported/);
  });

  it('formats a readable table', async () => {
    const text = formatSources(await collectSources({ home: env.home, repo: env.repo }), { allRepos: true });
    expect(text).toContain('Claude Code');
    expect(text).toContain('Repositories seen in agent logs:');
    expect(text).toContain(env.repo);
  });

  it('says so when there are no logs', async () => {
    const report = await collectSources({ home: path.join(env.home, 'nobody'), repo: env.repo });
    expect(formatSources(report)).toContain('No agent sessions found');
  });
});

describe('parseSince', () => {
  const now = new Date('2026-11-28T00:00:00.000Z');
  it.each([
    ['30d', '2026-10-29T00:00:00.000Z'],
    ['2w', '2026-11-14T00:00:00.000Z'],
    ['12h', '2026-11-27T12:00:00.000Z'],
    ['2026-11-01', '2026-11-01T00:00:00.000Z'],
  ])('%s', (input, expected) => {
    expect(parseSince(input, now)).toBe(expected);
  });
  it('rejects garbage', () => expect(() => parseSince('soon')).toThrow(/Invalid --since/));
});

describe('cli', () => {
  it('prints JSON for `sources --json`', () => {
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
    const out = execFileSync(
      process.execPath,
      ['--import', 'tsx', path.join(root, 'src', 'cli.ts'), 'sources', '--json', '--home', env.home, '--repo', env.repo],
      { encoding: 'utf8', cwd: root },
    );
    const report = JSON.parse(out);
    expect(report.repo.id).toBe(env.repo);
    expect(report.agents[0].repoEpisodes).toBe(2);
  });
});
