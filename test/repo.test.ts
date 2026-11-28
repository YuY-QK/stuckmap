import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearRepoCache, findRepo, toRepoRelative } from '../src/core/repo.js';
import { git, initRepo, tmpDir } from './helpers.js';

beforeEach(() => clearRepoCache());

describe('findRepo', () => {
  it('resolves the repository root from a nested directory', () => {
    const repo = path.join(tmpDir(), 'r');
    initRepo(repo);
    mkdirSync(path.join(repo, 'a', 'b'), { recursive: true });
    expect(findRepo(path.join(repo, 'a', 'b'))).toEqual({ id: repo, toplevel: repo });
  });

  it('collapses worktrees onto the main repository', () => {
    const root = tmpDir();
    const repo = path.join(root, 'main');
    initRepo(repo);
    const wt = path.join(root, 'wt');
    git(repo, 'worktree', 'add', '-q', wt);
    expect(findRepo(wt)).toEqual({ id: repo, toplevel: wt });
  });

  it('falls back to the nearest existing ancestor for deleted directories', () => {
    const repo = path.join(tmpDir(), 'r');
    initRepo(repo);
    const gone = path.join(repo, 'tmp-dir');
    mkdirSync(gone);
    rmSync(gone, { recursive: true });
    expect(findRepo(gone)?.id).toBe(repo);
  });

  it('returns null outside any repository', () => {
    expect(findRepo(tmpDir())).toBeNull();
  });
});

describe('toRepoRelative', () => {
  it('normalises absolute and relative paths', () => {
    const repo = path.join(tmpDir(), 'r');
    initRepo(repo);
    expect(toRepoRelative(repo, path.join(repo, 'src', 'a.ts'))).toBe('src/a.ts');
    expect(toRepoRelative(repo, 'b.ts', path.join(repo, 'src'))).toBe('src/b.ts');
    expect(toRepoRelative(repo, '/etc/passwd')).toBeNull();
    expect(toRepoRelative(repo, repo)).toBeNull();
  });
});
