import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AgentEvent, EditFingerprint, Session } from '../core/schema.js';
import { truncate } from '../core/schema.js';
import { shortHash } from '../util/hash.js';
import { readJsonl, type JsonlStats } from '../util/jsonl.js';
import { argvToCommand, classifyShell } from './shell.js';
import type { Adapter, DiscoverOptions, LoadResult } from './types.js';

/**
 * Codex CLI adapter.
 *
 * Rollouts live in `~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl`
 * (or under $CODEX_HOME). Each line is `{timestamp, type, payload}` with type:
 *   session_meta  — id, cwd, cli_version, source, git.branch
 *   turn_context  — cwd (and model settings) for the following turn
 *   response_item — message | function_call | function_call_output |
 *                   custom_tool_call(_output) (apply_patch) | local_shell_call | reasoning …
 *   event_msg     — user_message (what the human typed), turn_aborted, …
 * Shell output carries the exit code either as JSON metadata
 * ({"output":…,"metadata":{"exit_code":1}}) or as text ("Exit code: 1").
 * Older rollouts without the {type,payload} envelope are read too.
 */

type Json = Record<string, unknown>;

const RESPONSE_TYPES = new Set([
  'message',
  'function_call',
  'function_call_output',
  'custom_tool_call',
  'custom_tool_call_output',
  'local_shell_call',
  'reasoning',
]);
const DENIED_RE = /(rejected by (the )?user|denied by (the )?user|user (rejected|denied|declined)|not approved by (the )?user)/i;
const PATCH_FAILED_RE = /(apply_patch verification failed|failed to (apply|find)|invalid patch|patch (rejected|failed)|error: )/i;
const NO_MATCHES_RE = /^\s*(no matches found|no files found)?\s*$/i;

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const obj = (v: unknown): Json | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined);

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((c) => str(obj(c)?.text) ?? '')
    .filter(Boolean)
    .join('\n');
}

interface ParsedOutput {
  text: string;
  exitCode?: number;
  ok: boolean;
}

/** Normalize a function/custom tool output (string, JSON string, content items, or {content, success}). */
export function parseOutput(raw: unknown, isPatch = false): ParsedOutput {
  let text: string;
  let success: boolean | undefined;
  if (typeof raw === 'string') text = raw;
  else if (Array.isArray(raw)) text = contentText(raw);
  else {
    const o = obj(raw) ?? {};
    text = str(o.content) ?? contentText(o.content);
    if (typeof o.success === 'boolean') success = o.success;
  }

  let exitCode: number | undefined;
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Json;
      const meta = obj(parsed.metadata);
      if (typeof meta?.exit_code === 'number') exitCode = meta.exit_code;
      if (typeof parsed.output === 'string') text = parsed.output;
    } catch {
      // not JSON after all
    }
  }
  if (exitCode === undefined) {
    const m = /^(?:Exit code|Process exited with code):?\s*(-?\d+)/im.exec(text);
    if (m) exitCode = Number(m[1]);
  }
  let ok: boolean;
  if (exitCode !== undefined) ok = exitCode === 0;
  else if (success !== undefined) ok = success;
  else ok = !(DENIED_RE.test(text) || (isPatch && PATCH_FAILED_RE.test(text)));
  return { text, ...(exitCode !== undefined && { exitCode }), ok };
}

export interface PatchFile {
  path: string;
  kind: 'add' | 'update' | 'delete';
  fp: EditFingerprint;
}

/** Files and edit fingerprints of an apply_patch body ("*** Begin Patch … *** End Patch"). */
export function parsePatch(patch: string): PatchFile[] {
  const files: Array<{ path: string; kind: PatchFile['kind']; minus: string[]; plus: string[] }> = [];
  let cur: (typeof files)[number] | undefined;
  for (const line of patch.split('\n')) {
    const header = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line);
    if (header) {
      cur = { path: header[2]!.trim(), kind: header[1]!.toLowerCase() as PatchFile['kind'], minus: [], plus: [] };
      files.push(cur);
      continue;
    }
    const move = /^\*\*\* Move to: (.+)$/.exec(line);
    if (move && cur) {
      cur.path = move[1]!.trim();
      continue;
    }
    if (!cur || line.startsWith('***') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) cur.plus.push(line.slice(1));
    else if (line.startsWith('-')) cur.minus.push(line.slice(1));
  }
  return files.map((f) => ({
    path: f.path,
    kind: f.kind,
    fp: { before: f.kind === 'add' ? '' : shortHash(f.minus.join('\n')), after: shortHash(f.plus.join('\n')) },
  }));
}

/** The patch text inside a shell command (`apply_patch <<'EOF' … EOF`, or argv `["apply_patch", "<patch>"]`). */
function patchInCommand(cmd: string): string | null {
  const i = cmd.indexOf('*** Begin Patch');
  if (i < 0) return null;
  const j = cmd.indexOf('*** End Patch', i);
  return cmd.slice(i, j < 0 ? undefined : j + '*** End Patch'.length);
}

function patchCalls(id: string, t: string, rawName: string, patch: string, cwd?: string): AgentEvent[] {
  const files = parsePatch(patch);
  if (files.length === 0) return [{ kind: 'tool_call', t, id, category: 'edit', rawName, files: [], ...(cwd && { cwd }) }];
  // One event per file (same call id) so each file gets only its own fingerprint.
  return files.map((f) => ({
    kind: 'tool_call',
    t,
    id,
    category: f.kind === 'add' ? 'write' : 'edit',
    rawName,
    files: [f.path],
    editFp: [f.fp],
    ...(cwd && { cwd }),
  }));
}

function shellCall(id: string, t: string, rawName: string, command: string, cwd?: string): AgentEvent[] {
  const patch = patchInCommand(command);
  if (patch) return patchCalls(id, t, 'apply_patch', patch, cwd);
  const cls = classifyShell(command);
  return [
    {
      kind: 'tool_call',
      t,
      id,
      category: cls.category,
      rawName,
      files: cls.files,
      command: truncate(command, 2000),
      ...(cls.query !== undefined && { query: truncate(cls.query, 500) }),
      ...(cwd && { cwd }),
    },
  ];
}

function parseArgs(raw: unknown): Json {
  if (obj(raw)) return raw as Json;
  if (typeof raw !== 'string') return {};
  try {
    return obj(JSON.parse(raw)) ?? {};
  } catch {
    return {};
  }
}

/** Convert one function_call / custom_tool_call / local_shell_call into normalized events. */
export function callEvents(p: Json, t: string, cwd: string): AgentEvent[] {
  const type = str(p.type);
  const id = str(p.call_id) ?? str(p.id);
  if (!id) return [];

  if (type === 'local_shell_call') {
    const action = obj(p.action) ?? {};
    const argv = Array.isArray(action.command) ? action.command.map(String) : [];
    return shellCall(id, t, 'local_shell', argvToCommand(argv), str(action.working_directory) ?? cwd);
  }

  const name = str(p.name) ?? 'unknown';
  if (type === 'custom_tool_call') {
    const input = str(p.input) ?? '';
    if (name === 'apply_patch' || input.includes('*** Begin Patch')) return patchCalls(id, t, name, input, cwd);
    return [{ kind: 'tool_call', t, id, category: 'other', rawName: name, files: [], cwd }];
  }

  const args = parseArgs(p.arguments);
  const workdir = str(args.workdir) ?? cwd;
  switch (name) {
    case 'shell':
    case 'container.exec': {
      const argv = Array.isArray(args.command) ? args.command.map(String) : [];
      return shellCall(id, t, name, argvToCommand(argv), workdir);
    }
    case 'shell_command':
      return shellCall(id, t, name, str(args.command) ?? '', workdir);
    case 'exec_command':
      return shellCall(id, t, name, str(args.cmd) ?? str(args.command) ?? '', workdir);
    case 'apply_patch':
      return patchCalls(id, t, name, str(args.input) ?? str(args.patch) ?? '', cwd);
    case 'read_file':
    case 'view_image':
      return [{ kind: 'tool_call', t, id, category: 'read', rawName: name, files: [str(args.file_path) ?? str(args.path) ?? ''].filter(Boolean), cwd }];
    case 'list_dir':
    case 'grep_files': {
      const target = str(args.dir_path) ?? str(args.path);
      const query = str(args.pattern);
      return [
        {
          kind: 'tool_call',
          t,
          id,
          category: 'search',
          rawName: name,
          files: target ? [target] : [],
          ...(query !== undefined && { query }),
          cwd,
        },
      ];
    }
    default:
      return [{ kind: 'tool_call', t, id, category: 'other', rawName: name, files: [], cwd }];
  }
}

interface FileParse {
  id: string;
  file: string;
  isSubagent: boolean;
  version?: string;
  branch?: string;
  cwds: string[];
  events: AgentEvent[];
  firstAt?: string;
  lastAt?: string;
}

async function parseFile(file: string, stats: JsonlStats): Promise<FileParse> {
  const fp: FileParse = { id: path.basename(file, '.jsonl'), file, isSubagent: false, cwds: [], events: [] };
  const fallbackPrompts: AgentEvent[] = [];
  let sawUserMessageEvent = false;
  let cwd = '';
  const patchCallIds = new Set<string>();
  const searchCallIds = new Set<string>();
  const setCwd = (c: string | undefined) => {
    if (!c) return;
    cwd = c;
    if (!fp.cwds.includes(c)) fp.cwds.push(c);
  };

  for await (const line of readJsonl(file, stats)) {
    let type = str(line.type);
    let payload = obj(line.payload);
    const t = str(line.timestamp) ?? str(payload?.timestamp) ?? '';
    // Pre-envelope rollouts: bare session meta first, then bare response items.
    if (!payload) {
      if (type && RESPONSE_TYPES.has(type)) {
        payload = line;
        type = 'response_item';
      } else if (!type && str(line.id) && str(line.timestamp)) {
        payload = line;
        type = 'session_meta';
      } else {
        continue;
      }
    }
    if (t) {
      if (!fp.firstAt || t < fp.firstAt) fp.firstAt = t;
      if (!fp.lastAt || t > fp.lastAt) fp.lastAt = t;
    }

    if (type === 'session_meta') {
      const meta = obj(payload.meta) ?? payload;
      if (str(meta.id)) fp.id = str(meta.id)!;
      if (str(meta.cli_version)) fp.version = str(meta.cli_version);
      setCwd(str(meta.cwd));
      const branch = str(obj(payload.git)?.branch) ?? str(obj(meta.git)?.branch);
      if (branch) fp.branch = branch;
      const source = meta.source;
      if (obj(source) && ('subagent' in (source as Json) || 'sub_agent' in (source as Json))) fp.isSubagent = true;
      continue;
    }
    if (type === 'turn_context') {
      setCwd(str(payload.cwd));
      continue;
    }
    if (type === 'event_msg') {
      const kind = str(payload.type);
      if (kind === 'user_message') {
        sawUserMessageEvent = true;
        const text = str(payload.message) ?? '';
        if (text.trim()) fp.events.push({ kind: 'human_prompt', t, text: truncate(text), ...(cwd && { cwd }) });
      } else if (kind === 'turn_aborted' && str(payload.reason) === 'interrupted') {
        fp.events.push({ kind: 'interrupt', t });
      }
      continue;
    }
    if (type !== 'response_item') continue;

    const itemType = str(payload.type);
    if (itemType === 'message') {
      const role = str(payload.role);
      const text = contentText(payload.content);
      if (role === 'assistant' && text.trim()) {
        fp.events.push({ kind: 'agent_text', t, text: truncate(text, 2000) });
      } else if (role === 'user' && text.trim() && !text.trimStart().startsWith('<')) {
        fallbackPrompts.push({ kind: 'human_prompt', t, text: truncate(text), ...(cwd && { cwd }) });
        fp.events.push(fallbackPrompts[fallbackPrompts.length - 1]!);
      }
    } else if (itemType === 'function_call' || itemType === 'custom_tool_call' || itemType === 'local_shell_call') {
      const calls = callEvents(payload, t, cwd);
      for (const c of calls) {
        if (c.kind !== 'tool_call') continue;
        if (c.rawName === 'apply_patch' || c.category === 'edit' || c.category === 'write') patchCallIds.add(c.id);
        if (c.category === 'search') searchCallIds.add(c.id);
      }
      fp.events.push(...calls);
    } else if (itemType === 'function_call_output' || itemType === 'custom_tool_call_output') {
      const callId = str(payload.call_id);
      if (!callId) continue;
      const out = parseOutput(payload.output, patchCallIds.has(callId));
      fp.events.push({
        kind: 'tool_result',
        t,
        callId,
        ok: out.ok,
        ...(out.exitCode !== undefined && { exitCode: out.exitCode }),
        ...(!out.ok && { errorText: truncate(out.text) }),
        ...(out.ok && searchCallIds.has(callId) && out.exitCode === undefined && NO_MATCHES_RE.test(out.text) && { noMatches: true }),
        ...(!out.ok && out.exitCode === 1 && searchCallIds.has(callId) && out.text.trim() === '' && { noMatches: true }),
      });
      if (!out.ok && DENIED_RE.test(out.text)) fp.events.push({ kind: 'permission_denied', t, callId });
    }
  }

  // Typed user messages are the reliable human signal; response_item user messages also
  // contain injected context, so they are only used when the rollout has no user_message events.
  if (sawUserMessageEvent) {
    const drop = new Set(fallbackPrompts);
    fp.events = fp.events.filter((e) => !drop.has(e));
  }
  return fp;
}

async function* walk(dir: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (e.isFile() && e.name.endsWith('.jsonl')) yield full;
  }
}

function codexHome(opts: DiscoverOptions = {}): string {
  if (opts.home) return path.join(opts.home, '.codex');
  return process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex');
}

export const codex: Adapter = {
  kind: 'codex',
  displayName: 'Codex',

  logRoot(opts: DiscoverOptions = {}) {
    return path.join(codexHome(opts), 'sessions');
  },

  async discover(opts: DiscoverOptions = {}) {
    const home = codexHome(opts);
    const files: string[] = [];
    for (const sub of ['sessions', 'archived_sessions']) {
      const dir = path.join(home, sub);
      if (!existsSync(dir)) continue;
      for await (const f of walk(dir)) files.push(f);
    }
    return files.sort();
  },

  async load(files: string[]): Promise<LoadResult> {
    const stats: JsonlStats = { lines: 0, malformed: 0 };
    const byId = new Map<string, FileParse[]>();
    for (const file of files) {
      const parsed = await parseFile(file, stats);
      const list = byId.get(parsed.id) ?? [];
      list.push(parsed);
      byId.set(parsed.id, list);
    }

    const sessions: Session[] = [];
    for (const [id, parts] of byId) {
      parts.sort((a, b) => ((a.firstAt ?? '') < (b.firstAt ?? '') ? -1 : 1));
      const events = parts.flatMap((p) => p.events);
      const first = parts.map((p) => p.firstAt).filter(Boolean).sort()[0];
      const last = parts.map((p) => p.lastAt).filter(Boolean).sort().pop();
      if (!first || !last || events.length === 0) continue;
      const cwds = [...new Set(parts.flatMap((p) => p.cwds))];
      const version = parts.map((p) => p.version).filter(Boolean).pop();
      const branch = parts.map((p) => p.branch).filter(Boolean).pop();
      sessions.push({
        id,
        agent: 'codex',
        ...(version && { agentVersion: version }),
        sourceFiles: parts.map((p) => p.file),
        cwd: cwds[0] ?? '',
        cwds,
        ...(branch && { gitBranch: branch }),
        startedAt: first,
        endedAt: last,
        isSubagent: parts.some((p) => p.isSubagent),
        events,
      });
    }
    sessions.sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
    return { sessions, files: files.length, lines: stats.lines, malformedLines: stats.malformed };
  },
};
