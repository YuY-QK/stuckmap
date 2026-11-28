import { readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentEvent, EditFingerprint, Session, ToolCategory } from '../core/schema.js';
import { truncate } from '../core/schema.js';
import { shortHash } from '../util/hash.js';
import { readJsonl, type JsonlStats } from '../util/jsonl.js';
import type { Adapter, DiscoverOptions, LoadResult } from './types.js';

/**
 * Claude Code adapter.
 *
 * Logs live in `~/.claude/projects/<cwd with / replaced by ->/<sessionId>.jsonl`
 * (or under $CLAUDE_CONFIG_DIR). One JSON object per line; the lines that matter:
 *   - type "user":      human prompts (string content) or tool results (tool_result blocks)
 *   - type "assistant": one content block per line (text / thinking / tool_use)
 * Everything else (summaries, titles, queue ops, cost state…) is ignored.
 *
 * The same session can be written to several project dirs (e.g. after the cwd
 * changes), so entries are merged by sessionId and de-duplicated by uuid.
 * Sub-agent (sidechain) transcripts share the parent's sessionId and are kept
 * as separate sessions.
 */

type Json = Record<string, unknown>;

const INTERRUPT_MARK = '[Request interrupted by user';
const NO_MATCHES_RE = /^\s*(No matches found|No files found)\b/;
const DENIED_RE =
  /(the user doesn't want to (proceed|take this action)|user (rejected|denied)|permission (to use .+ )?(has been |was )?denied)/i;
const TEST_CMD_RE =
  /\b(pytest|py\.test|jest|vitest|mocha|ava|go test|cargo (nextest|test)|(npm|pnpm|yarn|bun)( run)? test|bun test|rspec|phpunit|mvn( \S+)* test|gradlew? test|tox|nox|ctest|dotnet test|mix test|deno test|playwright test)\b/;

const TOOL_CATEGORY: Record<string, ToolCategory> = {
  Read: 'read',
  NotebookRead: 'read',
  Grep: 'search',
  Glob: 'search',
  LS: 'search',
  Edit: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Write: 'write',
  Bash: 'shell',
};

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function obj(v: unknown): Json | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined;
}

function blocks(content: unknown): Json[] {
  return Array.isArray(content) ? content.filter((b): b is Json => !!obj(b)) : [];
}

/** Text of a tool_result / message content, whether string or block array. */
function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  return blocks(content)
    .map((b) => (b.type === 'text' ? (str(b.text) ?? '') : ''))
    .filter(Boolean)
    .join('\n');
}

export function categorize(toolName: string, command?: string): ToolCategory {
  const cat = TOOL_CATEGORY[toolName] ?? 'other';
  if (cat === 'shell' && command && TEST_CMD_RE.test(command)) return 'test';
  return cat;
}

function toolCall(block: Json, t: string, cwd: string | undefined): AgentEvent | null {
  const id = str(block.id);
  const name = str(block.name);
  if (!id || !name) return null;
  const input = obj(block.input) ?? {};
  const command = str(input.command);
  const category = categorize(name, command);

  const files: string[] = [];
  const filePath = str(input.file_path) ?? str(input.notebook_path);
  if (filePath) files.push(filePath);
  else if (category === 'search' && str(input.path)) files.push(str(input.path)!);

  let editFp: EditFingerprint[] | undefined;
  if (name === 'Edit') {
    editFp = [{ before: shortHash(str(input.old_string) ?? ''), after: shortHash(str(input.new_string) ?? '') }];
  } else if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    editFp = input.edits.map((e) => {
      const edit = obj(e) ?? {};
      return { before: shortHash(str(edit.old_string) ?? ''), after: shortHash(str(edit.new_string) ?? '') };
    });
  } else if (name === 'Write') {
    editFp = [{ before: '', after: shortHash(str(input.content) ?? '') }];
  }

  const query = str(input.pattern) ?? str(input.query);
  return {
    kind: 'tool_call',
    t,
    id,
    category,
    rawName: name,
    files,
    ...(command !== undefined && { command: truncate(command, 2000) }),
    ...(query !== undefined && { query: truncate(query, 500) }),
    ...(editFp && { editFp }),
    ...(cwd && { cwd }),
  };
}

function isHumanText(entry: Json, text: string): boolean {
  const origin = obj(entry.origin);
  if (origin) return origin.kind === 'human';
  // Older logs have no `origin`: drop injected markup (slash-command echoes,
  // local command output, reminders) and the transcript caveat.
  const trimmed = text.trimStart();
  return trimmed.length > 0 && !trimmed.startsWith('<') && !trimmed.startsWith('Caveat:');
}

/** Convert one log line into zero or more normalized events. */
export function entryToEvents(entry: Json): AgentEvent[] {
  const t = str(entry.timestamp) ?? '';
  const message = obj(entry.message);
  if (!message) return [];
  const events: AgentEvent[] = [];

  if (entry.type === 'user') {
    if (entry.isMeta === true) return [];
    const content = message.content;
    const results = blocks(content).filter((b) => b.type === 'tool_result');

    if (results.length > 0) {
      const decision = str(obj(entry.permissionDecision)?.decision);
      for (const r of results) {
        const callId = str(r.tool_use_id);
        if (!callId) continue;
        const text = contentText(r.content);
        const ok = r.is_error !== true;
        const exit = /^Exit code (\d+)/m.exec(text);
        events.push({
          kind: 'tool_result',
          t,
          callId,
          ok,
          ...(exit && { exitCode: Number(exit[1]) }),
          ...(!ok && { errorText: truncate(text) }),
          ...(ok && NO_MATCHES_RE.test(text) && { noMatches: true }),
        });
        if (!ok && (DENIED_RE.test(text) || (decision && /^(deny|denied|reject)/i.test(decision)))) {
          events.push({ kind: 'permission_denied', t, callId });
        }
        if (text.includes(INTERRUPT_MARK)) events.push({ kind: 'interrupt', t });
      }
      return events;
    }

    const text = contentText(content);
    if (text.includes(INTERRUPT_MARK)) return [{ kind: 'interrupt', t }];
    if (isHumanText(entry, text)) {
      const cwd = str(entry.cwd);
      events.push({ kind: 'human_prompt', t, text: truncate(text), ...(cwd && { cwd }) });
    }
    return events;
  }

  if (entry.type === 'assistant') {
    for (const b of blocks(message.content)) {
      if (b.type === 'text' && str(b.text)?.trim()) {
        events.push({ kind: 'agent_text', t, text: truncate(str(b.text)!, 2000) });
      } else if (b.type === 'tool_use') {
        const call = toolCall(b, t, str(entry.cwd));
        if (call) events.push(call);
      }
    }
  }
  return events;
}

interface Bucket {
  id: string;
  isSubagent: boolean;
  files: Set<string>;
  cwds: string[];
  version?: string;
  gitBranch?: string;
  entries: Map<string, { t: string; order: number; events: AgentEvent[] }>;
}

async function* walkJsonl(dir: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walkJsonl(full);
    else if (e.isFile() && e.name.endsWith('.jsonl')) yield full;
  }
}

export const claudeCode: Adapter = {
  kind: 'claude-code',
  displayName: 'Claude Code',

  logRoot(opts: DiscoverOptions = {}) {
    const home = opts.home ?? os.homedir();
    const configDir = opts.home ? path.join(home, '.claude') : (process.env.CLAUDE_CONFIG_DIR ?? path.join(home, '.claude'));
    return path.join(configDir, 'projects');
  },

  async discover(opts: DiscoverOptions = {}) {
    const root = this.logRoot(opts);
    if (!existsSync(root)) return [];
    const files: string[] = [];
    for await (const f of walkJsonl(root)) files.push(f);
    return files.sort();
  },

  async load(files: string[]): Promise<LoadResult> {
    const buckets = new Map<string, Bucket>();
    const stats: JsonlStats = { lines: 0, malformed: 0 };
    let order = 0;

    for (const file of files) {
      const inSubagentDir = file.split(path.sep).includes('subagents');
      for await (const entry of readJsonl(file, stats)) {
        const sessionId = str(entry.sessionId);
        const uuid = str(entry.uuid);
        if (!sessionId || !uuid) continue;

        const isSubagent = entry.isSidechain === true || inSubagentDir;
        const key = isSubagent ? `${sessionId}#${str(entry.agentId) ?? path.basename(file, '.jsonl')}` : sessionId;
        let b = buckets.get(key);
        if (!b) {
          b = { id: key, isSubagent, files: new Set(), cwds: [], entries: new Map() };
          buckets.set(key, b);
        }
        b.files.add(file);
        const cwd = str(entry.cwd);
        if (cwd && !b.cwds.includes(cwd)) b.cwds.push(cwd);
        const version = str(entry.version);
        if (version) b.version = version;
        const branch = str(entry.gitBranch);
        if (branch && branch !== 'HEAD') b.gitBranch = branch;

        if (!b.entries.has(uuid)) {
          b.entries.set(uuid, { t: str(entry.timestamp) ?? '', order: order++, events: entryToEvents(entry) });
        }
      }
    }

    const sessions: Session[] = [];
    for (const b of buckets.values()) {
      const ordered = [...b.entries.values()].sort((x, y) => (x.t < y.t ? -1 : x.t > y.t ? 1 : x.order - y.order));
      const stamps = ordered.map((e) => e.t).filter(Boolean);
      if (stamps.length === 0) continue;
      sessions.push({
        id: b.id,
        agent: 'claude-code',
        ...(b.version && { agentVersion: b.version }),
        sourceFiles: [...b.files].sort(),
        cwd: b.cwds[0] ?? '',
        cwds: b.cwds,
        ...(b.gitBranch && { gitBranch: b.gitBranch }),
        startedAt: stamps[0]!,
        endedAt: stamps[stamps.length - 1]!,
        isSubagent: b.isSubagent,
        events: ordered.flatMap((e) => e.events),
      });
    }
    sessions.sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
    return { sessions, files: files.length, lines: stats.lines, malformedLines: stats.malformed };
  },
};
