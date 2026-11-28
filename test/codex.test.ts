import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/analyze.js';
import { codex, parseOutput, parsePatch } from '../src/adapters/codex.js';
import { argvToCommand, classifyShell, tokenize } from '../src/adapters/shell.js';
import { buildScanReport } from '../src/commands/scan.js';
import { setupClaudeHome } from './helpers.js';

describe('codex adapter', () => {
  it('parses a rollout into normalized events', async () => {
    const env = setupClaudeHome('codex');
    const loaded = await codex.load(await codex.discover({ home: env.home }));
    expect(loaded.malformedLines).toBe(1);
    const s = loaded.sessions[0]!;
    expect(s).toMatchObject({ id: 'cdx-1', agent: 'codex', agentVersion: '0.63.0', gitBranch: 'main', isSubagent: false, cwd: env.repo });

    const prompts = s.events.filter((e) => e.kind === 'human_prompt').map((e) => e.kind === 'human_prompt' && e.text);
    // Typed user messages only: the injected <environment_context> and the duplicate response_item are ignored.
    expect(prompts).toEqual(['Make the theme tokens type-safe', 'also update money.ts', 'no, money.ts must stay untouched']);

    const calls = s.events.filter((e) => e.kind === 'tool_call');
    expect(calls.map((c) => [c.rawName, c.category])).toEqual([
      ['shell', 'read'],
      ['shell', 'search'],
      ['shell', 'search'],
      ['apply_patch', 'edit'],
      ['apply_patch', 'edit'],
      ['shell', 'test'],
      ['shell_command', 'read'],
      ['apply_patch', 'edit'],
      ['shell', 'shell'],
      ['update_plan', 'other'],
    ]);
    expect(calls[0]!.files).toEqual(['src/ui/theme.ts']);
    expect(calls[1]).toMatchObject({ query: 'tokens', files: ['src'] });
    expect(calls[3]!.editFp).toHaveLength(1);

    const results = s.events.filter((e) => e.kind === 'tool_result');
    expect(results.map((r) => r.ok)).toEqual([true, false, false, false, true, false, true, true, false, true]);
    expect(results[1]).toMatchObject({ exitCode: 1, noMatches: true });
    expect(results[3]!.errorText).toContain('apply_patch verification failed');
    expect(s.events.some((e) => e.kind === 'interrupt')).toBe(true);
    expect(s.events.some((e) => e.kind === 'permission_denied')).toBe(true);
  });

  it('finds the planted incidents', async () => {
    const env = setupClaudeHome('codex');
    const a = await analyze({ home: env.home, repo: env.repo, since: 'all', cache: false });
    const incidents = a.records
      .flatMap((r) => r.incidents)
      .map((i) => `${i.signal} ${i.file} ${i.units}`)
      .sort();
    expect(incidents).toEqual(
      [
        'edit_miss src/ui/theme.ts 1',
        'search_flail src/ui/theme.ts 1',
        'shell_fail src/ui/theme.ts 1',
        'shell_fail test/billing.test.ts 1',
        'human_correction src/money.ts 1',
      ].sort(),
    );
  });

  it('reads Claude Code and Codex logs together', async () => {
    const env = setupClaudeHome('mixed');
    const report = buildScanReport(await analyze({ home: env.home, repo: env.repo, since: 'all', cache: false }));
    expect(report.agents).toEqual({ 'claude-code': 9, codex: 3 });
    const codexOnly = buildScanReport(await analyze({ home: env.home, repo: env.repo, since: 'all', cache: false, agents: ['codex'] }));
    expect(codexOnly.episodes).toBe(3);
  });

  it('reads archived sessions and pre-envelope rollouts', async () => {
    const env = setupClaudeHome('basic');
    const dir = path.join(env.home, '.codex', 'archived_sessions');
    mkdirSync(dir, { recursive: true });
    const lines = [
      { id: 'old-1', timestamp: '2025-06-01T10:00:00.000Z', instructions: null },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<user_instructions>x</user_instructions>' }] },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'fix the parser' }] },
      { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'cat src/a.ts'] }), call_id: 'c1' },
      { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ output: 'x', metadata: { exit_code: 0 } }) },
    ];
    writeFileSync(path.join(dir, 'rollout-old.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n'));
    const loaded = await codex.load(await codex.discover({ home: env.home }));
    const s = loaded.sessions.find((x) => x.id === 'old-1')!;
    expect(s.events.filter((e) => e.kind === 'human_prompt').map((e) => e.kind === 'human_prompt' && e.text)).toEqual(['fix the parser']);
    expect(s.events.find((e) => e.kind === 'tool_call')).toMatchObject({ category: 'read', files: ['src/a.ts'] });
  });

  it('marks sub-agent sessions', async () => {
    const env = setupClaudeHome('basic');
    const dir = path.join(env.home, '.codex', 'sessions', '2026', '11', '01');
    mkdirSync(dir, { recursive: true });
    const meta = { timestamp: '2026-11-01T00:00:00.000Z', type: 'session_meta', payload: { id: 'sub-1', cwd: '/x', source: { subagent: 'review' } } };
    const msg = { timestamp: '2026-11-01T00:00:01.000Z', type: 'event_msg', payload: { type: 'user_message', message: 'review' } };
    writeFileSync(path.join(dir, 'rollout-sub.jsonl'), `${JSON.stringify(meta)}\n${JSON.stringify(msg)}\n`);
    const loaded = await codex.load(await codex.discover({ home: env.home }));
    expect(loaded.sessions.find((s) => s.id === 'sub-1')?.isSubagent).toBe(true);
  });
});

describe('parseOutput', () => {
  it.each([
    [JSON.stringify({ output: 'ok', metadata: { exit_code: 0 } }), true, 0],
    [JSON.stringify({ output: 'boom', metadata: { exit_code: 2 } }), false, 2],
    ['Exit code: 1\nWall time: 0.2 seconds\nOutput:\nFAIL', false, 1],
    ['exec command rejected by user', false, undefined],
    ['plain output', true, undefined],
  ])('%s', (raw, ok, exitCode) => {
    const out = parseOutput(raw);
    expect(out.ok).toBe(ok);
    expect(out.exitCode).toBe(exitCode);
  });

  it('accepts content items and {content, success}', () => {
    expect(parseOutput([{ type: 'input_text', text: 'Exit code: 3' }]).exitCode).toBe(3);
    expect(parseOutput({ content: 'nope', success: false }).ok).toBe(false);
  });

  it('treats patch verification failures as failures only for patches', () => {
    const text = 'apply_patch verification failed: Failed to find expected lines';
    expect(parseOutput(text, true).ok).toBe(false);
    expect(parseOutput(text, false).ok).toBe(true);
  });
});

describe('parsePatch', () => {
  it('extracts files, kinds, moves and fingerprints', () => {
    const files = parsePatch(
      [
        '*** Begin Patch',
        '*** Update File: src/a.ts',
        '@@ fn',
        ' context',
        '-old',
        '+new',
        '*** Add File: src/b.ts',
        '+export {}',
        '*** Update File: src/c.ts',
        '*** Move to: src/d.ts',
        '-x',
        '+y',
        '*** Delete File: src/e.ts',
        '*** End Patch',
      ].join('\n'),
    );
    expect(files.map((f) => [f.path, f.kind])).toEqual([
      ['src/a.ts', 'update'],
      ['src/b.ts', 'add'],
      ['src/d.ts', 'update'],
      ['src/e.ts', 'delete'],
    ]);
    expect(files[1]!.fp.before).toBe('');
    expect(files[0]!.fp.before).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('shell parsing', () => {
  it('tokenizes quotes and escapes', () => {
    expect(tokenize(`rg -n "foo bar" 'src dir' a\\ b`)).toEqual(['rg', '-n', 'foo bar', 'src dir', 'a b']);
  });

  it('unwraps bash -lc argv', () => {
    expect(argvToCommand(['bash', '-lc', 'cat a.ts'])).toBe('cat a.ts');
    expect(argvToCommand(['ls', '-la'])).toBe('ls -la');
  });

  it.each([
    ['sed -n 1,200p src/a.ts', 'read', ['src/a.ts'], undefined],
    ['cat src/a.ts src/b.ts | head -n 20', 'read', ['src/a.ts', 'src/b.ts'], undefined],
    ['nl -ba src/a.ts', 'read', ['src/a.ts'], undefined],
    ['cd web && cat src/app.tsx', 'read', ['web/src/app.tsx'], undefined],
    ["rg -n --glob '*.ts' prorate src lib", 'search', ['src', 'lib'], 'prorate'],
    ['grep -rn TODO .', 'search', ['.'], 'TODO'],
    ['ls src', 'search', ['src'], undefined],
    ['pnpm test -- billing', 'test', [], undefined],
    ["sed -i 's/a/b/' src/a.ts", 'shell', [], undefined],
    ['git status', 'shell', [], undefined],
  ])('%s', (cmd, category, files, query) => {
    const cls = classifyShell(cmd);
    expect(cls.category).toBe(category);
    expect(cls.files).toEqual(files);
    expect(cls.query).toBe(query);
  });
});
