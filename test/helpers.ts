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
const FRICTION_FILES = ['src/billing.ts', 'src/money.ts', 'src/ui/theme.ts', 'test/billing.test.ts'];

/** Which agent fixtures each set installs, and which files its repo has. */
const SETS = {
  basic: { claude: 'basic', codex: null, files: [] as string[] },
  friction: { claude: 'friction', codex: null, files: FRICTION_FILES },
  codex: { claude: null, codex: 'friction', files: FRICTION_FILES },
  mixed: { claude: 'friction', codex: 'friction', files: FRICTION_FILES },
} as const;

export type FixtureSet = keyof typeof SETS;

/**
 * Build a fake home directory with agent fixture logs installed, a real
 * git repo at __REPO__ (with a `sub/` directory) and a plain dir at __OTHER__.
 * Also returns a private cache dir so tests never touch ~/.cache.
 */
export function setupClaudeHome(set: FixtureSet = 'basic'): { home: string; repo: string; other: string; cacheDir: string } {
  const root = tmpDir();
  const home = path.join(root, 'home');
  const repo = path.join(root, 'work', 'demo-repo');
  const other = path.join(root, 'work', 'not-a-repo');
  const cacheDir = path.join(root, 'cache');
  const spec = SETS[set];
  initRepo(repo, [...spec.files]);
  mkdirSync(path.join(repo, 'sub'), { recursive: true });
  mkdirSync(other, { recursive: true });

  mkdirSync(home, { recursive: true });
  const replacements = { __REPO__: repo, __OTHER__: other };
  if (spec.claude) {
    const projects = path.join(home, '.claude', 'projects');
    cpSync(path.join(FIXTURES, 'claude-code', spec.claude, 'projects'), projects, { recursive: true });
    replaceInTree(projects, replacements);
  }
  if (spec.codex) {
    const sessions = path.join(home, '.codex', 'sessions');
    cpSync(path.join(FIXTURES, 'codex', spec.codex, 'sessions'), sessions, { recursive: true });
    replaceInTree(sessions, replacements);
  }
  return { home, repo, other, cacheDir };
}
