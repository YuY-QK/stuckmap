import path from 'node:path';
import { selectAdapters } from './adapters/index.js';
import { DEFAULT_IGNORE, loadConfig, type Config } from './config.js';
import { buildEpisodes, type Episode } from './core/episodes.js';
import { findRepo, type RepoInfo } from './core/repo.js';
import type { AgentKind } from './core/schema.js';
import { RepoScope } from './core/scope.js';
import { defaultCacheDir, loadStore, mergeRecords, saveStore, type EpisodeRecord } from './core/store.js';
import { excerpt } from './privacy/redact.js';
import { detectIncidents, type SignalContext } from './signals/index.js';
import { parseSince } from './util/time.js';

export interface AnalyzeOptions {
  /** Directory inside the repository to analyze (default: cwd). */
  repo?: string;
  home?: string;
  /** e.g. "30d", an ISO date, or "all". Defaults to the config's `since` (90d). */
  since?: string;
  agents?: string[];
  configPath?: string;
  /** Read and write the incident store (default true). */
  cache?: boolean;
  cacheDir?: string;
}

export interface Analysis {
  repo: RepoInfo;
  scope: RepoScope;
  config: Config;
  /** ISO cutoff, absent for "all". */
  since?: string;
  /** Episode records inside the time window (live + cached history). */
  records: EpisodeRecord[];
  /** How many of those came only from the cache (their logs are gone). */
  fromCache: number;
  agents: Partial<Record<AgentKind, number>>;
}

export async function analyze(opts: AnalyzeOptions = {}): Promise<Analysis> {
  const dir = path.resolve(opts.repo ?? process.cwd());
  const repo = findRepo(dir);
  if (!repo) throw new Error(`Not inside a git repository: ${dir} (use --repo <dir>)`);
  const config = loadConfig(repo.id, opts.configPath);
  const scope = new RepoScope(repo, [...DEFAULT_IGNORE, ...config.ignore]);

  const episodes: Episode[] = [];
  for (const adapter of selectAdapters(opts.agents)) {
    const files = await adapter.discover(opts.home ? { home: opts.home } : {});
    const { sessions } = await adapter.load(files);
    for (const s of sessions) episodes.push(...buildEpisodes(s));
  }

  const ctx: SignalContext = {
    config,
    resolveMentioned(file, cwd) {
      const rel = scope.relative(file, cwd);
      return rel !== null && scope.isKnownFile(rel) ? rel : null;
    },
  };

  const live: EpisodeRecord[] = scope.scopeEpisodes(episodes).map((ep) => ({
    key: `${ep.agent}:${ep.key}`,
    agent: ep.agent,
    sessionId: ep.sessionId,
    startedAt: ep.startedAt,
    endedAt: ep.endedAt,
    ...(ep.prompt !== undefined && { prompt: excerpt(ep.prompt, 200) }),
    touched: ep.touched,
    incidents: detectIncidents(ep, ctx),
  }));

  const useCache = opts.cache !== false;
  const cacheDir = opts.cacheDir ?? defaultCacheDir();
  let all = live;
  let cachedOnly = new Set<string>();
  if (useCache) {
    ({ all, cachedOnly } = mergeRecords(loadStore(repo.id, cacheDir), live));
    saveStore(repo.id, all, cacheDir);
  }

  const sinceValue = opts.since ?? config.since;
  const since = sinceValue === 'all' ? undefined : parseSince(sinceValue);
  const records = all
    .filter((r) => !since || r.endedAt >= since)
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0));

  const agents: Partial<Record<AgentKind, number>> = {};
  for (const r of records) agents[r.agent] = (agents[r.agent] ?? 0) + 1;

  return {
    repo,
    scope,
    config,
    ...(since && { since }),
    records,
    fromCache: records.filter((r) => cachedOnly.has(r.key)).length,
    agents,
  };
}
