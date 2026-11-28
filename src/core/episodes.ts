import type { AgentKind, Session, ToolCallEvent, ToolResultEvent } from './schema.js';

/**
 * Episode = everything the agent did between one human prompt and the next
 * (docs/design.md §2.1). Stuck signals are computed per episode.
 */
export interface CallRecord {
  call: ToolCallEvent;
  result?: ToolResultEvent;
  denied: boolean;
  /** Working directory the call ran in (call cwd, else the episode's running cwd). */
  cwd: string;
}

export interface Episode {
  /** `${sessionId}:${index}` — stable across runs, used as the cache key. */
  key: string;
  sessionId: string;
  agent: AgentKind;
  isSubagent: boolean;
  index: number;
  startedAt: string;
  endedAt: string;
  /** The human prompt that opened the episode (absent for leading / sub-agent activity). */
  prompt?: string;
  /** Working directory at the end of the episode. */
  cwd: string;
  calls: CallRecord[];
  /** Number of calls made before the user interrupted, if they did. */
  interruptedAfter?: number;
  /** The next human prompt in the same session, if any. */
  nextPrompt?: string;
  isLastInSession: boolean;
}

export function buildEpisodes(session: Session): Episode[] {
  const results = new Map<string, ToolResultEvent>();
  const denied = new Set<string>();
  for (const e of session.events) {
    if (e.kind === 'tool_result' && !results.has(e.callId)) results.set(e.callId, e);
    else if (e.kind === 'permission_denied') denied.add(e.callId);
  }

  const episodes: Episode[] = [];
  let cwd = session.cwd;
  let cur: Episode | null = null;

  const open = (t: string, prompt?: string): Episode => {
    const ep: Episode = {
      key: `${session.id}:${episodes.length}`,
      sessionId: session.id,
      agent: session.agent,
      isSubagent: session.isSubagent,
      index: episodes.length,
      startedAt: t,
      endedAt: t,
      ...(prompt !== undefined && { prompt }),
      cwd,
      calls: [],
      isLastInSession: false,
    };
    episodes.push(ep);
    return ep;
  };

  for (const e of session.events) {
    if (e.kind === 'human_prompt') {
      if (e.cwd) cwd = e.cwd;
      if (cur) cur.nextPrompt = e.text;
      cur = open(e.t, e.text);
      continue;
    }
    if (e.kind === 'tool_result' || e.kind === 'permission_denied') continue; // joined via callId
    cur ??= open(e.t);
    if (e.t && e.t > cur.endedAt) cur.endedAt = e.t;

    if (e.kind === 'tool_call') {
      if (e.cwd) cwd = e.cwd;
      const result = results.get(e.id);
      cur.calls.push({ call: e, ...(result && { result }), denied: denied.has(e.id), cwd });
      cur.cwd = cwd;
      if (result?.t && result.t > cur.endedAt) cur.endedAt = result.t;
    } else if (e.kind === 'interrupt') {
      cur.interruptedAfter ??= cur.calls.length;
    }
  }
  const last = episodes[episodes.length - 1];
  if (last) last.isLastInSession = true;
  return episodes;
}
