import { execFileSync, spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';
import type { CallRecord, Episode } from './episodes.js';
import type { RepoInfo } from './repo.js';
import { toRepoRelative } from './repo.js';

/**
 * Narrows episodes to one repository: resolves every touched path to a
 * repo-relative POSIX path, drops anything outside the repo, ignored by the
 * config globs, or ignored by git (docs/design.md §3.3).
 */
export interface ScopedCall extends CallRecord {
  /** Repo-relative files this call touched (after filtering). */
  rel: string[];
}

export interface ScopedEpisode extends Omit<Episode, 'calls'> {
  calls: ScopedCall[];
  /** Distinct repo-relative files touched in the episode. */
  touched: string[];
}

export function globToRegExp(glob: string): RegExp {
  const anchored = glob.includes('/') ? glob.replace(/^\/+/, '') : `**/${glob}`;
  let re = '';
  for (let i = 0; i < anchored.length; i++) {
    const ch = anchored[i]!;
    if (ch === '*') {
      if (anchored[i + 1] === '*') {
        const slash = anchored[i + 2] === '/';
        re += slash ? '(?:.*/)?' : '.*';
        i += slash ? 2 : 1;
      } else {
        re += '[^/]*';
      }
    } else if (ch === '?') {
      re += '[^/]';
    } else {
      re += /[.+^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
    }
  }
  return new RegExp(`^${re}$`);
}

function gitLines(cwd: string, args: string[], input?: string): string[] {
  try {
    if (input !== undefined) {
      const r = spawnSync('git', ['-C', cwd, ...args], { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
      return (r.stdout ?? '').split('\0').filter(Boolean);
    }
    return execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 256 * 1024 * 1024,
    })
      .split(/\0|\n/)
      .filter(Boolean);
  } catch {
    return [];
  }
}

export class RepoScope {
  readonly id: string;
  /** Top-level dirs of every worktree of this repo (main first). */
  readonly toplevels: string[];
  readonly tracked: Set<string>;
  private readonly ignore: RegExp[];
  private accepted = new Set<string>();

  constructor(repo: RepoInfo, ignoreGlobs: string[]) {
    this.id = repo.id;
    const worktrees = gitLines(repo.id, ['worktree', 'list', '--porcelain'])
      .filter((l) => l.startsWith('worktree '))
      .map((l) => l.slice('worktree '.length));
    this.toplevels = [...new Set([repo.id, repo.toplevel, ...worktrees])];
    this.tracked = new Set(gitLines(repo.id, ['ls-files', '-z']));
    this.ignore = ignoreGlobs.map(globToRegExp);
  }

  contains(dir: string): boolean {
    return this.toplevels.some((top) => dir === top || dir.startsWith(top + path.sep));
  }

  /** Repo-relative path, or null when outside the repo or matched by an ignore glob. */
  relative(file: string, cwd: string): string | null {
    const abs = path.isAbsolute(file) ? file : path.resolve(cwd, file);
    for (const top of this.toplevels) {
      const rel = toRepoRelative(top, abs);
      if (rel !== null) return this.ignore.some((re) => re.test(rel)) ? null : rel;
    }
    return null;
  }

  /** Searches often target directories; those are not files to rank. */
  private isDirectory(rel: string): boolean {
    if (this.tracked.has(rel)) return false;
    for (const top of this.toplevels) {
      try {
        if (statSync(path.join(top, rel)).isDirectory()) return true;
      } catch {
        // missing in this worktree
      }
    }
    return false;
  }

  /** Whether a path mentioned in output (e.g. a stack trace) is a real file of this repo. */
  isKnownFile(rel: string): boolean {
    return this.tracked.has(rel) || this.accepted.has(rel);
  }

  /** Scope episodes to this repo. Episodes that neither ran here nor touched its files are dropped. */
  scopeEpisodes(episodes: Episode[]): ScopedEpisode[] {
    const candidates = new Set<string>();
    const staged = episodes.map((ep) => ({
      ep,
      calls: ep.calls.map((c) => {
        const rel = [...new Set(c.call.files.map((f) => this.relative(f, c.cwd)).filter((r): r is string => r !== null))];
        rel.forEach((r) => candidates.add(r));
        return { ...c, rel };
      }),
    }));

    // git check-ignore never reports tracked files, so tracked-but-ignored files stay in.
    const untracked = [...candidates].filter((r) => !this.tracked.has(r));
    const gitIgnored = new Set(
      untracked.length ? gitLines(this.id, ['check-ignore', '--stdin', '-z'], untracked.join('\0') + '\0') : [],
    );
    for (const c of candidates) if (!gitIgnored.has(c) && !this.isDirectory(c)) this.accepted.add(c);

    const out: ScopedEpisode[] = [];
    for (const { ep, calls } of staged) {
      const scopedCalls = calls.map((c) => ({ ...c, rel: c.rel.filter((r) => this.accepted.has(r)) }));
      const touched = [...new Set(scopedCalls.flatMap((c) => c.rel))];
      if (touched.length === 0 && !this.contains(ep.cwd)) continue;
      out.push({ ...ep, calls: scopedCalls, touched });
    }
    return out;
  }
}
