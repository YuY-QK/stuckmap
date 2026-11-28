import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/analyze.js';
import { anonymizePath, buildCardSvg, writeCard } from '../src/commands/card.js';
import { buildCompare, findNoteDates, formatCompare, parseRange } from '../src/commands/compare.js';
import { buildScanReport } from '../src/commands/scan.js';
import { renderBlock } from '../src/docs/writer.js';
import { setupClaudeHome, tmpDir } from './helpers.js';

async function friction() {
  const env = setupClaudeHome('friction');
  const a = await analyze({ home: env.home, repo: env.repo, since: 'all', cache: false });
  return { env, a };
}

describe('parseRange', () => {
  it('parses closed, open-ended and inclusive day ranges', () => {
    expect(parseRange('2026-11-01..2026-11-15')).toEqual({ from: '2026-11-01T00:00:00.000Z', to: '2026-11-16T00:00:00.000Z' });
    expect(parseRange('2026-11-01..')).toEqual({ from: '2026-11-01T00:00:00.000Z' });
    expect(parseRange('..2026-11-15')).toEqual({ to: '2026-11-16T00:00:00.000Z' });
  });
  it.each(['2026-11-01', 'x..y', '2026-11-15..2026-11-01'])('rejects %s', (v) => {
    expect(() => parseRange(v)).toThrow();
  });
});

describe('compare', () => {
  // The friction fixture: session F on 2026-11-20 (rough), session G on 2026-11-21 (calm).
  it('compares two explicit windows', async () => {
    const { a } = await friction();
    const r = buildCompare(a, { before: parseRange('2026-11-20..2026-11-20'), after: parseRange('2026-11-21..2026-11-21') });
    expect(r.before).toMatchObject({ episodes: 4, rfi: 8.5 });
    expect(r.after).toMatchObject({ episodes: 5, rfi: 0 });
    expect(r.rfiChange).toBe(-100);
    const billing = r.files.find((f) => f.file === 'src/billing.ts')!;
    expect(billing.before!.raw).toBe(13);
    expect(billing.after!.raw).toBe(0);
    expect(billing.change).toBeLessThan(0);
    expect(r.warnings[0]).toMatch(/Few episodes/);
  });

  it('splits around the date notes were added and marks noted files', async () => {
    const { env, a } = await friction();
    writeFileSync(
      path.join(env.repo, 'AGENTS.md'),
      `# demo\n\n${renderBlock([{ file: 'src/billing.ts', notes: [{ text: 'x', evidence: ['E1'] }] }], '2026-11-21')}\n`,
    );
    expect([...findNoteDates(a)]).toEqual([['src/billing.ts', '2026-11-21']]);
    const r = buildCompare(a, { now: new Date('2026-11-22T00:00:00Z') });
    expect(r.before.from).toBe('2026-11-20T00:00:00.000Z');
    expect(r.after.from).toBe('2026-11-21T00:00:00.000Z');
    expect(r.files.find((f) => f.file === 'src/billing.ts')?.notedAt).toBe('2026-11-21');
    const text = formatCompare(r);
    expect(text).toContain('RFI (whole repo)');
    expect(text).toContain('← notes added 2026-11-21');
    expect(text).toContain('Files with stuckmap notes changed by');
  });

  it('asks for a split when no notes exist', async () => {
    const { a } = await friction();
    expect(() => buildCompare(a)).toThrow(/Pass --split/);
    expect(() => buildCompare(a, { split: 'soon' })).toThrow(/Invalid --split/);
  });
});

describe('card', () => {
  it('renders an SVG with the ranking and no raw paths when anonymized', async () => {
    const { a } = await friction();
    const report = buildScanReport(a);
    const svg = buildCardSvg(report);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('src/money.ts');
    expect(svg).toContain('Where AI agents get stuck in demo-repo');
    expect(svg).toContain(report.rfi.toFixed(2));

    const anon = buildCardSvg(report, { anonymize: true });
    expect(anon).not.toContain('money');
    expect(anon).not.toContain('demo-repo');
    expect(anon).toContain('a private repository');
  });

  it('anonymizes paths stably, keeping extensions', () => {
    expect(anonymizePath('src/billing/proration.ts')).toMatch(/^dir-[0-9a-f]{4}\/dir-[0-9a-f]{4}\/file-[0-9a-f]{4}\.ts$/);
    expect(anonymizePath('src/a.ts')).toBe(anonymizePath('src/a.ts'));
  });

  it('escapes file names', async () => {
    const { a } = await friction();
    const report = buildScanReport(a);
    report.files[0]!.file = 'src/<script>&.ts';
    expect(buildCardSvg(report)).not.toContain('<script>');
  });

  it('writes SVG and PNG files', async () => {
    const { a } = await friction();
    const svg = buildCardSvg(buildScanReport(a));
    const dir = tmpDir();
    const s = await writeCard(path.join(dir, 'c.svg'), svg);
    expect(readFileSync(s.path, 'utf8')).toBe(svg);
    const p = await writeCard(path.join(dir, 'c.png'), svg);
    const head = readFileSync(p.path).subarray(0, 8);
    expect(head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
  });
});
