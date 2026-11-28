/**
 * Unified Agent Events — the normalized model every adapter produces.
 * Downstream code (episodes, signals, scoring, outputs) never looks at raw logs.
 * See docs/design.md §3.1.
 */

export type AgentKind = 'claude-code' | 'codex' | 'gemini-cli' | 'swe-agent' | 'openhands';

export type ToolCategory = 'read' | 'search' | 'edit' | 'write' | 'shell' | 'test' | 'other';

export interface Session {
  id: string;
  agent: AgentKind;
  agentVersion?: string;
  /** Raw log files this session was assembled from (a session can span several). */
  sourceFiles: string[];
  /** First working directory seen in the session. */
  cwd: string;
  /** Every distinct working directory seen in the session. */
  cwds: string[];
  gitBranch?: string;
  /** ISO timestamps. */
  startedAt: string;
  endedAt: string;
  /** True for sub-agent / sidechain sessions. */
  isSubagent: boolean;
  events: AgentEvent[];
}

export interface EditFingerprint {
  /** Short hash of the text being replaced ('' for a brand-new file). */
  before: string;
  /** Short hash of the replacement text. */
  after: string;
}

export type AgentEvent =
  | { kind: 'human_prompt'; t: string; text: string; cwd?: string }
  | { kind: 'interrupt'; t: string }
  | { kind: 'agent_text'; t: string; text: string }
  | {
      kind: 'tool_call';
      t: string;
      id: string;
      category: ToolCategory;
      rawName: string;
      /** Files (or directories, for searches) the call touches. Absolute or cwd-relative. */
      files: string[];
      command?: string;
      query?: string;
      editFp?: EditFingerprint[];
      /** Working directory the call ran in, when the log records it. */
      cwd?: string;
    }
  | {
      kind: 'tool_result';
      t: string;
      callId: string;
      ok: boolean;
      exitCode?: number;
      errorText?: string;
      /** A search that succeeded but found nothing. */
      noMatches?: boolean;
    }
  | { kind: 'permission_denied'; t: string; callId: string };

export type AgentEventKind = AgentEvent['kind'];
export type ToolCallEvent = Extract<AgentEvent, { kind: 'tool_call' }>;
export type ToolResultEvent = Extract<AgentEvent, { kind: 'tool_result' }>;

/** Max characters kept for any free text copied out of a log. */
export const MAX_TEXT = 4096;

export function truncate(text: string, max = MAX_TEXT): string {
  return text.length <= max ? text : `${text.slice(0, max)}…[truncated ${text.length - max} chars]`;
}
