import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/analyze.js';
import { buildReportData, renderReport } from '../src/commands/report.js';
import { buildScanReport } from '../src/commands/scan.js';
import { toScorable } from '../src/report/data.js';
import { safeJson } from '../src/report/template.js';
import { scoreRecords } from '../src/scoring/core.js';
import { setupClaudeHome, tmpDir } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

async function frictionAnalysis(mutate?: (log: string) => string) {
  const env = setupClaudeHome('friction');
  if (mutate) {
    const log = path.join(env.home, '.claude', 'projects', '-REPO', 'sess-f.jsonl');
    writeFileSync(log, mutate(readFileSync(log, 'utf8')));
  }
  const a = await analyze({ home: env.home, repo: env.repo, since: 'all', cache: false });
  return { env, a };
}

describe('buildReportData', () => {
  it('embeds files, episodes and evidence compactly', async () => {
    const { a } = await frictionAnalysis();
    const data = buildReportData(a, { now: new Date('2026-11-28T00:00:00Z') });
    expect(data.episodes).toHaveLength(9);
    expect(data.files.map((f) => f.p).sort()).toEqual(
      ['README.md', 'src/auth.ts', 'src/billing.ts', 'src/money.ts', 'src/ui/theme.ts', 'test/billing.test.ts'].sort(),
    );
    expect(data.files.find((f) => f.p === 'src/billing.ts')).toEqual({ p: 'src/billing.ts', loc: 1, exists: true });
    expect(data.files.find((f) => f.p === 'src/auth.ts')).toMatchObject({ loc: 0, exists: false });
    expect(data.texts).toContain('Fix the proration rounding bug');
    expect(data.repoName).toBe('demo-repo');
    expect(data.generatedAt).toBe('2026-11-28T00:00:00.000Z');
  });

  it('scores identically in the browser and the CLI', async () => {
    const { a } = await frictionAnalysis();
    const data = buildReportData(a);
    const browser = scoreRecords(toScorable(data, data.episodes), data.params);
    const cli = buildScanReport(a);
    expect(browser.rfi).toBe(cli.rfi);
    expect(browser.files.map((f) => [f.file, f.score, f.raw, f.exposure])).toEqual(
      cli.files.map((f) => [f.file, f.score, f.raw, f.exposure]),
    );
  });

  it('omits all free text with excerpts off', async () => {
    const { a } = await frictionAnalysis();
    const data = buildReportData(a, { excerpts: false });
    expect(data.texts).toEqual([]);
    expect(data.episodes.every((e) => e[3] === -1 && e[5].every((i) => i[4].length === 0))).toBe(true);
    expect(data.excerpts).toBe(false);
  });

  it('caps evidence to the most recent incidents per file', async () => {
    const { a } = await frictionAnalysis();
    const data = buildReportData(a, { evidencePerFile: 1 });
    const money = data.files.findIndex((f) => f.p === 'src/money.ts');
    const withEvidence = data.episodes.flatMap((e) => e[5]).filter((i) => i[1] === money && i[4].length > 0);
    expect(withEvidence).toHaveLength(1);
  });
});

describe('renderReport', () => {
  it('produces a self-contained page with no external resources', async () => {
    const { a } = await frictionAnalysis();
    const html = await renderReport(buildReportData(a));
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)=["']?https?:/i);
    expect(html).not.toMatch(/@import|url\(\s*["']?https?:/i);
    expect(Buffer.byteLength(html)).toBeLessThan(2 * 1024 * 1024);
  });

  it('cannot be broken out of by text in the logs', async () => {
    const payload = '</script><script>alert(1)</script><!--';
    const { a } = await frictionAnalysis((log) => log.replace('Fix the proration rounding bug', payload));
    const html = await renderReport(buildReportData(a));
    expect(html).not.toContain('<script>alert(1)');
    expect(html.match(/<\/script>/g)).toHaveLength(2); // the data block and the app
    expect(safeJson({ s: payload })).not.toMatch(/[<>&]/);
  });

  it('does not leak secrets from the logs', async () => {
    const secret = `ghp_${'Ab12Cd34Ef56'.repeat(3)}`;
    const { a } = await frictionAnalysis((log) => log.replace('AssertionError: expected 33 to be 33.33', `token=${secret}`));
    const html = await renderReport(buildReportData(a));
    expect(html).not.toContain(secret);
    expect(html).toContain('‹redacted›');
  });
});

describe('cli report', () => {
  it('writes the HTML file', () => {
    const env = setupClaudeHome('friction');
    const out = path.join(tmpDir(), 'r.html');
    const text = execFileSync(
      process.execPath,
      ['--import', 'tsx', path.join(ROOT, 'src', 'cli.ts'), 'report', '-o', out, '--since', 'all', '--home', env.home, '--repo', env.repo],
      { encoding: 'utf8', cwd: ROOT, env: { ...process.env, STUCKMAP_CACHE_DIR: env.cacheDir } },
    );
    expect(text).toContain('9 episodes');
    expect(existsSync(out)).toBe(true);
    expect(readFileSync(out, 'utf8')).toContain('id="stuckmap-data"');
  });
});

// Real-browser smoke test: runs where Playwright + Chromium are installed, skipped elsewhere.
const require = createRequire(import.meta.url);
// Playwright isn't a dependency (CI runners have no browsers), so type just what we use.
interface PwPage {
  on(event: 'pageerror', fn: (e: Error) => void): void;
  on(event: 'console', fn: (m: { type(): string; text(): string }) => void): void;
  route(url: string, fn: (r: { request(): { url(): string }; continue(): Promise<void>; abort(): Promise<void> }) => unknown): Promise<void>;
  goto(url: string): Promise<unknown>;
  locator(sel: string): {
    count(): Promise<number>;
    innerText(): Promise<string>;
    click(): Promise<void>;
    first(): { innerText(): Promise<string>; click(): Promise<void> };
    isVisible(): Promise<boolean>;
    isHidden(): Promise<boolean>;
  };
  keyboard: { press(key: string): Promise<void> };
  fill(sel: string, value: string): Promise<void>;
  selectOption(sel: string, value: string): Promise<unknown>;
}
interface Pw {
  chromium: { launch(): Promise<{ newPage(o: object): Promise<PwPage>; close(): Promise<void> }> };
}
let playwright: Pw | null = null;
try {
  playwright = require('playwright') as Pw;
} catch {
  playwright = null;
}

describe.skipIf(!playwright)('report in a browser', () => {
  it('renders, filters and opens the drawer without errors or network access', async () => {
    const { a } = await frictionAnalysis();
    const file = path.join(tmpDir(), 'report.html');
    writeFileSync(file, await renderReport(buildReportData(a)));

    const browser = await playwright!.chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors: string[] = [];
      let requests = 0;
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.route('**/*', (r) => (r.request().url().startsWith('file:') ? r.continue() : (requests++, r.abort())));
      await page.goto(`file://${file}`);

      expect(await page.locator('#kpi-rfi').innerText()).toBe('3.78');
      expect(await page.locator('#treemap .cell').count()).toBe(6);
      expect(await page.locator('.rank-btn').first().innerText()).toContain('src/money.ts');

      await page.locator('.rank-btn').first().click();
      await expect.poll(() => page.locator('#drawer').isVisible()).toBe(true);
      expect(await page.locator('#drawer-body').innerText()).toContain('search flail');
      await page.keyboard.press('Escape');
      expect(await page.locator('#drawer').isHidden()).toBe(true);

      await page.fill('#f-find', 'billing');
      expect(await page.locator('#treemap .cell').count()).toBe(2);

      await page.selectOption('#f-window', '7');
      expect(await page.locator('#kpi-episodes').innerText()).toBe('0');

      expect(errors).toEqual([]);
      expect(requests).toBe(0);
    } finally {
      await browser.close();
    }
  });
});
