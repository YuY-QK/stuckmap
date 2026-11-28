import path from 'node:path';
import { selectAdapters } from '../adapters/index.js';
import { buildEpisodes } from '../core/episodes.js';
import { findRepo, type RepoInfo } from '../core/repo.js';
import type { AgentKind, Session } from '../core/schema.js';
import { renderTable } from '../util/table.js';
import { day, parseSince } from '../util/time.js';

export interface SourcesOptions {
  home?: string;
  /** Directory whose repository we report on. Defaults to process.cwd(). */
  repo?: string;
  since?: string;
  agents?: string[];
}

export interface AgentSourceSummary {
  agent: AgentKind;
  displayName: string;
  logRoot: string;
  files: number;
  sessions: number;
  subagentSessions: number;
  malformedLines: number;
  firstAt?: string;
  lastAt?: string;
  /** Sessions (excluding sub-agents) that ran inside the target repo. */
  repoSessions: number;
  /** Human prompts in those sessions — each one starts an episode. */
  repoEpisodes: number;
}

export interface RepoSummary {
  id: string;
  sessions: number;
  episodes: number;
  agents: AgentKind[];
  lastAt: string;
}

export interface SourcesReport {
  repo: RepoInfo | null;
  since?: string;
  agents: AgentSourceSummary[];
  repos: RepoSummary[];
}

/**
 * Prompted episodes per repository for one session. Attribution is per episode
 * (by the directory it ran in), so a session that moves between repositories
 * is split correctly.
 */
export function episodesByRepo(session: Session): Map<string, number> {
  const perRepo = new Map<string, number>();
  for (const ep of buildEpisodes(session)) {
    const repo = findRepo(ep.cwd);
    if (!repo) continue;
    perRepo.set(repo.id, (perRepo.get(repo.id) ?? 0) + (ep.prompt !== undefined ? 1 : 0));
  }
  return perRepo;
}

export async function collectSources(opts: SourcesOptions = {}): Promise<SourcesReport> {
  const repo = findRepo(path.resolve(opts.repo ?? process.cwd()));
  const cutoff = opts.since ? parseSince(opts.since) : undefined;
  const repoMap = new Map<string, RepoSummary>();
  const agents: AgentSourceSummary[] = [];

  for (const adapter of selectAdapters(opts.agents)) {
    const files = await adapter.discover(opts.home ? { home: opts.home } : {});
    const loaded = await adapter.load(files);
    const sessions = cutoff ? loaded.sessions.filter((s) => s.endedAt >= cutoff) : loaded.sessions;

    const summary: AgentSourceSummary = {
      agent: adapter.kind,
      displayName: adapter.displayName,
      logRoot: adapter.logRoot(opts.home ? { home: opts.home } : {}),
      files: loaded.files,
      sessions: 0,
      subagentSessions: 0,
      malformedLines: loaded.malformedLines,
      repoSessions: 0,
      repoEpisodes: 0,
    };

    for (const s of sessions) {
      if (s.isSubagent) {
        summary.subagentSessions++;
        continue;
      }
      summary.sessions++;
      if (!summary.firstAt || s.startedAt < summary.firstAt) summary.firstAt = s.startedAt;
      if (!summary.lastAt || s.endedAt > summary.lastAt) summary.lastAt = s.endedAt;

      for (const [id, episodes] of episodesByRepo(s)) {
        let r = repoMap.get(id);
        if (!r) {
          r = { id, sessions: 0, episodes: 0, agents: [], lastAt: s.endedAt };
          repoMap.set(id, r);
        }
        r.sessions++;
        r.episodes += episodes;
        if (!r.agents.includes(adapter.kind)) r.agents.push(adapter.kind);
        if (s.endedAt > r.lastAt) r.lastAt = s.endedAt;
        if (repo && id === repo.id) {
          summary.repoSessions++;
          summary.repoEpisodes += episodes;
        }
      }
    }
    agents.push(summary);
  }

  const repos = [...repoMap.values()].sort((a, b) => b.episodes - a.episodes || (a.lastAt < b.lastAt ? 1 : -1));
  return { repo, ...(cutoff && { since: cutoff }), agents, repos };
}

export function formatSources(report: SourcesReport, opts: { allRepos?: boolean } = {}): string {
  const out: string[] = [];
  const range = report.since ? ` · since ${day(report.since)}` : '';
  out.push(report.repo ? `stuckmap sources · ${report.repo.id}${range}` : `stuckmap sources · (not inside a git repository)${range}`);
  out.push('');

  const rows = report.agents.map((a) => [
    a.displayName,
    String(a.files),
    String(a.sessions),
    String(a.subagentSessions),
    report.repo ? String(a.repoSessions) : '—',
    report.repo ? String(a.repoEpisodes) : '—',
    a.sessions ? `${day(a.firstAt)} → ${day(a.lastAt)}` : '—',
  ]);
  out.push(
    renderTable(
      ['Agent', 'Log files', 'Sessions', 'Sub-agents', 'In this repo', 'Episodes', 'Time range'],
      rows,
      [1, 2, 3, 4, 5],
    ),
  );
  out.push('');
  for (const a of report.agents) {
    const warn = a.malformedLines ? ` (${a.malformedLines} malformed lines skipped)` : '';
    out.push(`  ${a.displayName} logs: ${a.logRoot}${a.files ? '' : '  — not found'}${warn}`);
  }

  const showRepos = opts.allRepos || !report.repo;
  if (showRepos && report.repos.length > 0) {
    out.push('');
    out.push('Repositories seen in agent logs:');
    out.push(
      renderTable(
        ['Repository', 'Sessions', 'Episodes', 'Agents', 'Last active'],
        report.repos.map((r) => [r.id, String(r.sessions), String(r.episodes), r.agents.join(','), day(r.lastAt)]),
        [1, 2],
      ),
    );
  }

  out.push('');
  const total = report.agents.reduce((n, a) => n + a.sessions, 0);
  if (total === 0) {
    out.push('No agent sessions found. Run stuckmap after using Claude Code in a project.');
  } else if (report.repo && report.agents.every((a) => a.repoSessions === 0)) {
    out.push('No sessions for this repository yet. Use --all-repos to see where your agents have worked.');
  } else {
    out.push('Next: run `stuckmap scan` in a repository to rank the files where agents got stuck.');
  }
  return out.join('\n');
}
