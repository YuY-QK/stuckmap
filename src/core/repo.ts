import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

/**
 * Repository matching (docs/design.md §3.3).
 *
 * A repo is identified by the directory that owns its *common* git dir, so all
 * worktrees of one repository collapse into a single id.
 */
export interface RepoInfo {
  /** Canonical repo id: the main worktree's top-level directory. */
  id: string;
  /** Top-level directory of the worktree that contains the queried path. */
  toplevel: string;
}

const cache = new Map<string, RepoInfo | null>();

function git(cwd: string, args: string[]): string | null {
  try {
    return execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function real(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** Nearest ancestor (or self) that still exists — log cwds may point at deleted dirs. */
function nearestExisting(dir: string): string | null {
  let cur = path.resolve(dir);
  for (;;) {
    if (existsSync(cur)) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

export function findRepo(dir: string): RepoInfo | null {
  const key = path.resolve(dir);
  if (cache.has(key)) return cache.get(key) ?? null;

  let info: RepoInfo | null = null;
  const existing = nearestExisting(key);
  if (existing) {
    const toplevel = git(existing, ['rev-parse', '--show-toplevel']);
    const common = git(existing, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    if (toplevel) {
      let id = real(toplevel);
      if (common && path.basename(common) === '.git') id = real(path.dirname(common));
      info = { id, toplevel: real(toplevel) };
    }
  }
  cache.set(key, info);
  return info;
}

export function clearRepoCache(): void {
  cache.clear();
}

/** POSIX-style path of `file` relative to `root`, or null if it lies outside. */
export function toRepoRelative(root: string, file: string, cwd?: string): string | null {
  const abs = path.isAbsolute(file) ? file : path.resolve(cwd ?? root, file);
  const rel = path.relative(real(root), real(abs));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}
