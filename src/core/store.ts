import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Incident } from '../signals/types.js';
import type { AgentKind } from './schema.js';

/**
 * Incident store (docs/design.md §3.4). Agents delete old transcripts (Claude
 * Code keeps ~30 days by default), so every scan persists what it extracted
 * and later scans merge live logs over the stored history.
 *
 * Only redacted, truncated evidence is stored — never full transcripts.
 */
export const STORE_VERSION = 1;

export interface EpisodeRecord {
  key: string;
  agent: AgentKind;
  sessionId: string;
  startedAt: string;
  endedAt: string;
  /** Redacted excerpt of the prompt that opened the episode. */
  prompt?: string;
  /** Repo-relative files the episode touched (exposure). */
  touched: string[];
  incidents: Incident[];
}

export function defaultCacheDir(): string {
  if (process.env.STUCKMAP_CACHE_DIR) return process.env.STUCKMAP_CACHE_DIR;
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
  return path.join(base, 'stuckmap');
}

function repoDir(cacheDir: string, repoId: string): string {
  const hash = createHash('sha1').update(repoId).digest('hex').slice(0, 16);
  return path.join(cacheDir, hash);
}

const fileName = `episodes.v${STORE_VERSION}.jsonl`;

export function loadStore(repoId: string, cacheDir = defaultCacheDir()): Map<string, EpisodeRecord> {
  const records = new Map<string, EpisodeRecord>();
  const file = path.join(repoDir(cacheDir, repoId), fileName);
  if (!existsSync(file)) return records;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as EpisodeRecord;
      if (r && typeof r.key === 'string' && Array.isArray(r.incidents)) records.set(r.key, r);
    } catch {
      // A corrupt line costs one episode of history, not the whole store.
    }
  }
  return records;
}

export function saveStore(repoId: string, records: Iterable<EpisodeRecord>, cacheDir = defaultCacheDir()): void {
  const dir = repoDir(cacheDir, repoId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const body = [...records].map((r) => JSON.stringify(r)).join('\n');
  const file = path.join(dir, fileName);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, body ? `${body}\n` : '', { mode: 0o600 });
  renameSync(tmp, file);
  writeFileSync(
    path.join(dir, 'meta.json'),
    `${JSON.stringify({ repo: repoId, version: STORE_VERSION, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    { mode: 0o600 },
  );
}

/** Live records win over stored ones; stored-only records are history whose logs are gone. */
export function mergeRecords(
  stored: Map<string, EpisodeRecord>,
  live: EpisodeRecord[],
): { all: EpisodeRecord[]; cachedOnly: Set<string> } {
  const merged = new Map(stored);
  for (const r of live) merged.set(r.key, r);
  const liveKeys = new Set(live.map((r) => r.key));
  const cachedOnly = new Set([...merged.keys()].filter((k) => !liveKeys.has(k)));
  return { all: [...merged.values()], cachedOnly };
}
