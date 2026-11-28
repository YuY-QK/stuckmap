/**
 * Regenerates the demo assets (examples/demo-report.html, docs/images/card.png,
 * docs/images/report.png) from SYNTHETIC agent logs about this repository's own
 * files. Nothing here comes from real sessions.
 *
 *   pnpm build && pnpm tsx scripts/make-demo.ts
 *
 * The report screenshot needs Playwright + Chromium; it is skipped without them.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Small seeded PRNG so the demo is identical on every run. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(7);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

const files = execFileSync('git', ['-C', ROOT, 'ls-files'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && !f.startsWith('fixtures/') && !f.startsWith('examples/') && !/lock|LICENSE|\.png$/.test(f));
const hard: Record<string, number> = {
  'src/core/scope.ts': 0.55,
  'src/adapters/claude-code.ts': 0.5,
  'src/report/app.ts': 0.45,
  'src/signals/shell-fail.ts': 0.4,
  'src/privacy/redact.ts': 0.35,
  'src/signals/path-extract.ts': 0.3,
};
const prompts = ['add the codex adapter', 'fix the flaky scan test', 'refactor scoring', 'make the report look better', 'handle worktrees', 'support --since all'];

const tmp = mkdtempSync(path.join(os.tmpdir(), 'stuckmap-demo-'));
const projects = path.join(tmp, 'home', '.claude', 'projects', '-demo');
mkdirSync(projects, { recursive: true });

const start = Date.UTC(2026, 8, 15, 9);
for (let s = 0; s < 160; s++) {
  let clock = start + (s * 11 + int(0, 5)) * 3600_000;
  let n = 0;
  const lines: string[] = [];
  const w = (d: Record<string, unknown>) => {
    clock += int(5, 40) * 1000;
    lines.push(JSON.stringify({ ...d, sessionId: `demo-${s}`, uuid: `d${s}-${++n}`, timestamp: new Date(clock).toISOString(), cwd: ROOT }));
  };
  for (let ep = int(2, 6); ep > 0; ep--) {
    w({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: pick(prompts) } });
    const target = rand() < 0.5 ? pick(Object.keys(hard)) : pick(files);
    const p = hard[target] ?? 0.08;
    for (let c = int(2, 7); c > 0; c--) {
      const id = `t${s}-${ep}-${c}`;
      const name = pick(['Read', 'Edit', 'Edit', 'Bash']);
      const file = rand() < 0.7 ? target : pick(files);
      const err = rand() < p;
      const input = name === 'Bash' ? { command: 'pnpm test' } : { file_path: path.join(ROOT, file), old_string: `a${c}`, new_string: `b${c}` };
      w({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
      const msg = name === 'Edit' ? 'String to replace not found in file.' : `Exit code 1\nFAIL test/scan.test.ts\n  at x (${path.join(ROOT, file)}:12:3)`;
      w({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: err ? msg : 'ok', is_error: err }] } });
    }
  }
  if (rand() < 0.35) {
    w({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: pick(['不对，这里不能这样改', 'no, that broke the tests', 'still failing']) } });
  }
  writeFileSync(path.join(projects, `s${s}.jsonl`), `${lines.join('\n')}\n`);
}

const cli = (...args: string[]) =>
  execFileSync(process.execPath, [path.join(ROOT, 'dist', 'cli.js'), ...args, '--home', path.join(tmp, 'home'), '--repo', ROOT, '--since', 'all', '--no-cache'], {
    encoding: 'utf8',
  });

mkdirSync(path.join(ROOT, 'examples'), { recursive: true });
mkdirSync(path.join(ROOT, 'docs', 'images'), { recursive: true });
const report = path.join(ROOT, 'examples', 'demo-report.html');
console.log(cli('report', '-o', report));
console.log(cli('card', '-o', path.join(ROOT, 'docs', 'images', 'card.png')));

const require = createRequire(import.meta.url);
try {
  const { chromium } = require('playwright') as typeof import('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, colorScheme: 'light' });
  await page.goto(`file://${report}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ROOT, 'docs', 'images', 'report.png'), clip: { x: 0, y: 0, width: 1280, height: 860 } });
  await browser.close();
  console.log('Wrote docs/images/report.png');
} catch (err) {
  console.log(`Skipped the report screenshot (${err instanceof Error ? err.message.split('\n')[0] : String(err)})`);
}
rmSync(tmp, { recursive: true, force: true });
