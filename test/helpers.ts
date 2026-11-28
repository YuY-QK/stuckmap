import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

export function tmpDir(prefix = 'stuckmap-'): string {
  return realpathSync(mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function initRepo(dir: string, files: string[] = []): void {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'test');
  writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  for (const f of files) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), `// ${f}\n`);
  }
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
}

function replaceInTree(dir: string, replacements: Record<string, string>): void {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      replaceInTree(full, replacements);
    } else {
      let text = readFileSync(full, 'utf8');
      for (const [from, to] of Object.entries(replacements)) text = text.split(from).join(to);
      writeFileSync(full, text);
    }
  }
}

/** Files committed to the fixture repository, per fixture set. */
const REPO_FILES: Record<FixtureSet, string[]> = {
  basic: [],
  friction: ['src/billing.ts', 'src/money.ts', 'src/ui/theme.ts', 'test/billing.test.ts'],
};

export type FixtureSet = 'basic' | 'friction';

/**
 * Build a fake home directory with a Claude Code fixture set installed, a real
 * git repo at __REPO__ (with a `sub/` directory) and a plain dir at __OTHER__.
 * Also returns a private cache dir so tests never touch ~/.cache.
 */
export function setupClaudeHome(set: FixtureSet = 'basic'): { home: string; repo: string; other: string; cacheDir: string } {
  const root = tmpDir();
  const home = path.join(root, 'home');
  const repo = path.join(root, 'work', 'demo-repo');
  const other = path.join(root, 'work', 'not-a-repo');
  const cacheDir = path.join(root, 'cache');
  initRepo(repo, REPO_FILES[set]);
  mkdirSync(path.join(repo, 'sub'), { recursive: true });
  mkdirSync(other, { recursive: true });

  const projects = path.join(home, '.claude', 'projects');
  cpSync(path.join(FIXTURES, 'claude-code', set, 'projects'), projects, { recursive: true });
  replaceInTree(projects, { __REPO__: repo, __OTHER__: other });
  return { home, repo, other, cacheDir };
}
