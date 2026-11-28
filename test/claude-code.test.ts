import { beforeAll, describe, expect, it } from 'vitest';
import { categorize, claudeCode } from '../src/adapters/claude-code.js';
import type { AgentEvent, Session } from '../src/core/schema.js';
import { setupClaudeHome } from './helpers.js';

let env: ReturnType<typeof setupClaudeHome>;
let sessions: Session[];
let malformed: number;

beforeAll(async () => {
  env = setupClaudeHome();
  const files = await claudeCode.discover({ home: env.home });
  const loaded = await claudeCode.load(files);
  sessions = loaded.sessions;
  malformed = loaded.malformedLines;
});

const byId = (id: string) => sessions.find((s) => s.id === id)!;
const kinds = (events: AgentEvent[]) => events.map((e) => e.kind);

describe('claude-code adapter', () => {
  it('discovers main, duplicated and sub-agent log files', async () => {
    const files = await claudeCode.discover({ home: env.home });
    expect(files).toHaveLength(4);
  });

  it('merges a session split across project dirs and de-duplicates by uuid', () => {
    const a = byId('sess-a');
    expect(a.sourceFiles).toHaveLength(2);
    expect(a.cwds).toEqual([env.repo, `${env.repo}/sub`]);
    expect(a.events.filter((e) => e.kind === 'human_prompt')).toHaveLength(2);
    expect(a.events.filter((e) => e.kind === 'tool_call' && e.rawName === 'Read')).toHaveLength(1);
    expect(a.endedAt).toBe('2026-11-20T10:10:01.000Z');
    expect(a.agentVersion).toBe('2.1.300');
    expect(a.gitBranch).toBe('main');
  });

  it('produces events in order, skipping meta and non-uuid lines', () => {
    expect(kinds(byId('sess-a').events)).toEqual([
      'human_prompt', // Fix the proration rounding bug
      'tool_call', // Read
      'tool_result',
      'tool_call', // Edit (fails)
      'tool_result',
      'tool_call', // Bash test (fails)
      'tool_result',
      'agent_text',
      'interrupt',
      'human_prompt', // 不对…
      'tool_call', // Write (denied)
      'tool_result',
      'permission_denied',
      'tool_call', // MultiEdit
      'tool_result',
      'tool_call', // Grep (from the duplicate file)
      'tool_result',
    ]);
  });

  it('maps tool calls to categories, files and edit fingerprints', () => {
    const calls = byId('sess-a').events.filter((e) => e.kind === 'tool_call');
    expect(calls.map((c) => [c.rawName, c.category])).toEqual([
      ['Read', 'read'],
      ['Edit', 'edit'],
      ['Bash', 'test'],
      ['Write', 'write'],
      ['MultiEdit', 'edit'],
      ['Grep', 'search'],
    ]);
    const edit = calls[1]!;
    expect(edit.files).toEqual([`${env.repo}/src/billing.ts`]);
    expect(edit.editFp).toHaveLength(1);
    expect(edit.editFp![0]!.before).toMatch(/^[0-9a-f]{12}$/);
    expect(calls[4]!.editFp).toHaveLength(2);
    expect(calls[3]!.editFp![0]!.before).toBe('');
    expect(calls[2]!.command).toBe('pnpm test billing');
    expect(calls[5]).toMatchObject({ query: 'roundHalfEven', files: [`${env.repo}/src`], cwd: `${env.repo}/sub` });
  });

  it('records failed results with error text and exit codes', () => {
    const results = byId('sess-a').events.filter((e) => e.kind === 'tool_result');
    expect(results.map((r) => r.ok)).toEqual([true, false, false, false, true, true]);
    expect(results[1]!.errorText).toContain('String to replace not found');
    expect(results[2]!.exitCode).toBe(1);
    expect(results[0]!.errorText).toBeUndefined();
  });

  it('keeps sub-agent transcripts as separate sessions', () => {
    const sub = byId('sess-a#agent-x');
    expect(sub.isSubagent).toBe(true);
    expect(byId('sess-a').isSubagent).toBe(false);
  });

  it('recognises human prompts in older logs without an origin field', () => {
    const prompts = byId('sess-b').events.filter((e) => e.kind === 'human_prompt');
    expect(prompts.map((p) => p.kind === 'human_prompt' && p.text)).toEqual(['list the python files']);
  });

  it('counts malformed lines instead of failing', () => {
    expect(malformed).toBe(1);
  });
});

describe('categorize', () => {
  it.each([
    ['Bash', 'pytest -x tests/', 'test'],
    ['Bash', 'cd web && pnpm run test -- auth', 'test'],
    ['Bash', 'go test ./...', 'test'],
    ['Bash', 'ls -la', 'shell'],
    ['Bash', 'cat latest.txt', 'shell'],
    ['mcp__github__get_file_contents', undefined, 'other'],
  ])('%s %s → %s', (tool, command, expected) => {
    expect(categorize(tool, command)).toBe(expected);
  });
});
