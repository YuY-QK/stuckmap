import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyze } from '../src/analyze.js';
import { formatDocs, runDocs } from '../src/commands/docs.js';
import { buildScanReport } from '../src/commands/scan.js';
import { buildEvidencePacks } from '../src/docs/evidence.js';
import { buildPrompt, extractJson, parseResponse } from '../src/docs/prompt.js';
import { applyBlock, BEGIN, END, planWrites, readNoteDates, renderBlock, resolveTargetName } from '../src/docs/writer.js';
import { setupClaudeHome, tmpDir } from './helpers.js';

async function setup(mutate?: (log: string) => string) {
  const env = setupClaudeHome('friction');
  if (mutate) {
    const log = path.join(env.home, '.claude', 'projects', '-REPO', 'sess-f.jsonl');
    writeFileSync(log, mutate(readFileSync(log, 'utf8')));
  }
  const a = await analyze({ home: env.home, repo: env.repo, since: 'all', cache: false });
  return { env, a };
}

const NOW = new Date('2026-11-28T12:00:00Z');

/** A model answer citing real evidence ids from the packs. */
function answerFor(packs: ReturnType<typeof buildEvidencePacks>): string {
  const money = packs.find((p) => p.file === 'src/money.ts')!;
  const billing = packs.find((p) => p.file === 'src/billing.ts')!;
  return [
    'Here you go:',
    '```json',
    JSON.stringify({
      files: [
        {
          file: 'src/money.ts',
          notes: [
            { text: 'Amounts are integer cents; never use floats here.', evidence: [money.items[0]!.id] },
            { text: 'Generic advice with no citation.', evidence: [] },
          ],
        },
        { file: 'src/billing.ts', notes: [{ text: 'Run pnpm test billing after editing.', evidence: [billing.items[0]!.id.slice(1)] }] },
        { file: 'src/unknown.ts', notes: [{ text: 'Not a ranked file.', evidence: ['E1'] }] },
      ],
    }),
    '```',
  ].join('\n');
}

describe('evidence packs and prompt', () => {
  it('collects evidence for the ranked files with global ids', async () => {
    const { a } = await setup();
    const packs = buildEvidencePacks(a, buildScanReport(a), 5);
    expect(packs.map((p) => p.file)).toEqual(['src/money.ts', 'src/ui/theme.ts', 'src/billing.ts']);
    const ids = packs.flatMap((p) => p.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(packs[2]!.items.map((i) => i.signal).sort()).toEqual(['edit_miss', 'edit_revert', 'edit_thrash', 'human_correction']);
  });

  it('builds a prompt that carries the evidence and the output contract', async () => {
    const { a } = await setup();
    const packs = buildEvidencePacks(a, buildScanReport(a), 5);
    const prompt = buildPrompt(packs, 'demo-repo');
    expect(prompt).toContain('## src/billing.ts');
    expect(prompt).toContain('不对，金额要用整数分来算');
    expect(prompt).toContain('{"files":[{"file":"<path>"');
    expect(prompt).toContain('Do not use any tools');
  });

  it('never puts secrets from the logs into the prompt', async () => {
    const secret = `sk-ant-api03-${'Zz9Yy8Xx7'.repeat(4)}`;
    const { a } = await setup((log) => log.replace('不对，金额要用整数分来算', `不对 ${secret}`));
    const prompt = buildPrompt(buildEvidencePacks(a, buildScanReport(a), 5), 'demo');
    expect(prompt).not.toContain(secret);
  });
});

describe('parseResponse', () => {
  it('keeps only cited notes for ranked files', async () => {
    const { a } = await setup();
    const packs = buildEvidencePacks(a, buildScanReport(a), 5);
    const { files, dropped } = parseResponse(answerFor(packs), packs);
    expect(files.map((f) => [f.file, f.notes.map((n) => n.text)])).toEqual([
      ['src/money.ts', ['Amounts are integer cents; never use floats here.']],
      ['src/billing.ts', ['Run pnpm test billing after editing.']],
    ]);
    expect(dropped).toBe(2);
  });

  it('caps notes per file and long notes', async () => {
    const { a } = await setup();
    const packs = buildEvidencePacks(a, buildScanReport(a), 5);
    const id = packs[0]!.items[0]!.id;
    const notes = Array.from({ length: 6 }, (_, i) => ({ text: `${i} ${'x'.repeat(400)}`, evidence: [id] }));
    const { files } = parseResponse(JSON.stringify({ files: [{ file: packs[0]!.file, notes }] }), packs);
    expect(files[0]!.notes).toHaveLength(4);
    expect(files[0]!.notes[0]!.text.length).toBeLessThanOrEqual(280);
  });

  it('rejects answers without JSON', () => {
    expect(() => extractJson('sorry, I cannot help')).toThrow(/no JSON object/);
    expect(() => parseResponse('{"nope":1}', [])).toThrow(/no "files" array/);
  });
});

describe('writer', () => {
  const files = [{ file: 'src/a.ts', notes: [{ text: 'Use cents.', evidence: ['E1'] }] }];

  it('appends a block, then replaces only that block', () => {
    const first = applyBlock('# Project\n\nOwn notes.\n', renderBlock(files, '2026-11-28'));
    expect(first).toContain('# Project\n\nOwn notes.\n\n<!-- stuckmap:begin -->');
    expect(first).toContain('- Use cents.');
    const second = applyBlock(`${first}\n## After\n`, renderBlock([{ file: 'src/a.ts', notes: [{ text: 'Changed.', evidence: ['E1'] }] }], '2026-11-29'));
    expect(second.match(new RegExp(BEGIN, 'g'))).toHaveLength(1);
    expect(second).toContain('- Changed.');
    expect(second).not.toContain('- Use cents.');
    expect(second).toContain('Own notes.');
    expect(second).toContain('## After');
    expect(second.indexOf(END)).toBeLessThan(second.indexOf('## After'));
  });

  it('records when notes were written per file', () => {
    expect([...readNoteDates(renderBlock(files, '2026-11-28'))]).toEqual([['src/a.ts', '2026-11-28']]);
  });

  it('picks AGENTS.md, then CLAUDE.md, then creates AGENTS.md', () => {
    const dir = tmpDir();
    expect(resolveTargetName(dir)).toBe('AGENTS.md');
    writeFileSync(path.join(dir, 'CLAUDE.md'), '');
    expect(resolveTargetName(dir)).toBe('CLAUDE.md');
    writeFileSync(path.join(dir, 'AGENTS.md'), '');
    expect(resolveTargetName(dir)).toBe('AGENTS.md');
    expect(resolveTargetName(dir, 'CLAUDE.md')).toBe('CLAUDE.md');
    expect(() => resolveTargetName(dir, 'README.md')).toThrow(/--target/);
  });

  it('plans one write per directory in nested mode', () => {
    const repo = tmpDir();
    const writes = planWrites(
      repo,
      [
        { file: 'src/a.ts', notes: [{ text: 'A', evidence: ['E1'] }] },
        { file: 'src/b.ts', notes: [{ text: 'B', evidence: ['E2'] }] },
        { file: 'README.md', notes: [{ text: 'R', evidence: ['E3'] }] },
      ],
      { nested: true, date: '2026-11-28' },
    );
    expect(writes.map((w) => w.display)).toEqual(['src/AGENTS.md', 'AGENTS.md']);
    expect(writes[0]!.after).toContain('### `a.ts`');
    expect(writes[0]!.after).toContain('<!-- stuckmap:file src/a.ts 2026-11-28 -->');
  });
});

describe('runDocs', () => {
  it('previews by default and writes with --write', async () => {
    const { env, a } = await setup();
    const packs = buildEvidencePacks(a, buildScanReport(a), 5);
    const answer = path.join(tmpDir(), 'answer.json');
    writeFileSync(answer, answerFor(packs));

    const dry = await runDocs(a, { response: answer, now: NOW });
    expect(dry.kind).toBe('notes');
    expect(existsSync(path.join(env.repo, 'AGENTS.md'))).toBe(false);
    const text = formatDocs(dry);
    expect(text).toContain('Would create AGENTS.md');
    expect(text).toContain('based on: E');
    expect(text).toContain('Dry run');

    const wet = await runDocs(a, { response: answer, write: true, now: NOW });
    expect(formatDocs(wet)).toContain('Updated AGENTS.md');
    const written = readFileSync(path.join(env.repo, 'AGENTS.md'), 'utf8');
    expect(written).toContain('<!-- stuckmap:file src/money.ts 2026-11-28 -->');
    expect(written).toContain('- Amounts are integer cents; never use floats here.');
  });

  it('writes the prompt to a file with --llm none', async () => {
    const { a } = await setup();
    const promptOut = path.join(tmpDir(), 'p.md');
    const r = await runDocs(a, { llm: 'none', promptOut });
    expect(r.kind).toBe('prompt');
    expect(readFileSync(promptOut, 'utf8')).toContain('<evidence>');
    expect(formatDocs(r)).toContain('--response');
  });

  it('refuses when the model gives no usable notes', async () => {
    const { a } = await setup();
    const answer = path.join(tmpDir(), 'a.json');
    writeFileSync(answer, JSON.stringify({ files: [{ file: 'src/money.ts', notes: [{ text: 'x', evidence: ['E999'] }] }] }));
    await expect(runDocs(a, { response: answer })).rejects.toThrow(/no usable notes/);
  });

  it('rejects unknown backends', async () => {
    const { a } = await setup();
    await expect(runDocs(a, { llm: 'gpt' })).rejects.toThrow(/--llm must be one of/);
  });
});

describe('CLI backends', () => {
  const saved = { claude: process.env.STUCKMAP_CLAUDE_BIN, codex: process.env.STUCKMAP_CODEX_BIN };
  afterEach(() => {
    process.env.STUCKMAP_CLAUDE_BIN = saved.claude ?? '';
    process.env.STUCKMAP_CODEX_BIN = saved.codex ?? '';
    if (!saved.claude) delete process.env.STUCKMAP_CLAUDE_BIN;
    if (!saved.codex) delete process.env.STUCKMAP_CODEX_BIN;
  });

  /** A fake agent CLI: records argv/cwd/stdin, then answers like the real one would. */
  function fakeBin(kind: 'claude' | 'codex', answer: string, exitCode = 0): { bin: string; record: string } {
    const dir = tmpDir();
    const record = path.join(dir, 'record.json');
    const answerFile = path.join(dir, 'answer.txt');
    writeFileSync(answerFile, answer);
    const bin = path.join(dir, kind);
    writeFileSync(
      bin,
      `#!${process.execPath}
const fs = require('fs');
const input = fs.readFileSync(0, 'utf8');
const argv = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({ argv, cwd: process.cwd(), input }));
const answer = fs.readFileSync(${JSON.stringify(answerFile)}, 'utf8');
if (${exitCode} !== 0) { process.stderr.write('quota exceeded'); process.exit(${exitCode}); }
const i = argv.indexOf('--output-last-message');
if (i >= 0) { fs.writeFileSync(argv[i + 1], answer); process.stdout.write('codex log noise'); }
else process.stdout.write(answer);
`,
    );
    chmodSync(bin, 0o755);
    return { bin, record };
  }

  it('claude-cli pipes the prompt to `claude -p` in an empty temp dir', async () => {
    const { env, a } = await setup();
    const fake = fakeBin('claude', answerFor(buildEvidencePacks(a, buildScanReport(a), 5)));
    process.env.STUCKMAP_CLAUDE_BIN = fake.bin;
    const logs: string[] = [];
    const r = await runDocs(a, { llm: 'claude-cli', model: 'claude-opus-5-5', log: (m) => logs.push(m) });
    expect(r.kind).toBe('notes');
    const rec = JSON.parse(readFileSync(fake.record, 'utf8'));
    expect(rec.argv).toEqual(['-p', '--output-format', 'text', '--model', 'claude-opus-5-5']);
    expect(rec.input).toContain('<evidence>');
    expect(rec.cwd).not.toContain(env.repo);
    expect(existsSync(rec.cwd)).toBe(false); // cleaned up
    expect(logs[0]).toMatch(/Sending \d+ redacted evidence item/);
  });

  it('codex-cli reads the final message from --output-last-message', async () => {
    const { a } = await setup();
    const fake = fakeBin('codex', answerFor(buildEvidencePacks(a, buildScanReport(a), 5)));
    process.env.STUCKMAP_CODEX_BIN = fake.bin;
    const r = await runDocs(a, { llm: 'codex-cli' });
    expect(r.kind === 'notes' && r.notes.length).toBe(2);
    const rec = JSON.parse(readFileSync(fake.record, 'utf8'));
    expect(rec.argv.slice(0, 4)).toEqual(['exec', '--skip-git-repo-check', '--sandbox', 'read-only']);
    expect(rec.argv[rec.argv.length - 1]).toBe('-');
  });

  it('reports a failing or missing CLI clearly', async () => {
    const { a } = await setup();
    process.env.STUCKMAP_CLAUDE_BIN = fakeBin('claude', '', 3).bin;
    await expect(runDocs(a, { llm: 'claude-cli' })).rejects.toThrow(/claude exited with code 3:\nquota exceeded/);
    process.env.STUCKMAP_CLAUDE_BIN = path.join(tmpDir(), 'no-such-claude');
    await expect(runDocs(a, { llm: 'claude-cli' })).rejects.toThrow(/was not found on PATH/);
  });
});
