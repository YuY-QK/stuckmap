import type { ScopedCall, ScopedEpisode } from '../src/core/scope.js';
import type { EditFingerprint, ToolCategory } from '../src/core/schema.js';
import { DEFAULT_CONFIG, type Config } from '../src/config.js';
import type { SignalContext } from '../src/signals/types.js';

/** Terse synthetic episodes for signal unit tests. */
export interface CallSpec {
  name?: string;
  cat: ToolCategory;
  files?: string[];
  ok?: boolean;
  error?: string;
  denied?: boolean;
  fp?: EditFingerprint[];
  noMatches?: boolean;
  command?: string;
  noResult?: boolean;
}

let n = 0;
export function episode(calls: CallSpec[], extra: Partial<ScopedEpisode> = {}): ScopedEpisode {
  const scoped: ScopedCall[] = calls.map((c, i) => {
    const id = `c${++n}`;
    const t = `2026-11-20T10:00:${String(i).padStart(2, '0')}.000Z`;
    const ok = c.ok ?? (c.error === undefined && !c.denied);
    return {
      call: {
        kind: 'tool_call',
        t,
        id,
        category: c.cat,
        rawName: c.name ?? c.cat,
        files: c.files ?? [],
        ...(c.command !== undefined && { command: c.command }),
        ...(c.fp && { editFp: c.fp }),
      },
      ...(!c.noResult && {
        result: {
          kind: 'tool_result' as const,
          t,
          callId: id,
          ok,
          ...(c.error !== undefined && { errorText: c.error }),
          ...(c.noMatches && { noMatches: true }),
        },
      }),
      denied: c.denied ?? false,
      cwd: '/repo',
      rel: c.files ?? [],
    };
  });
  return {
    key: 's:0',
    sessionId: 's',
    agent: 'claude-code',
    isSubagent: false,
    index: 0,
    startedAt: '2026-11-20T10:00:00.000Z',
    endedAt: '2026-11-20T10:01:00.000Z',
    prompt: 'do the thing',
    cwd: '/repo',
    isLastInSession: false,
    touched: [...new Set(scoped.flatMap((c) => c.rel))],
    ...extra,
    calls: scoped,
  };
}

export function context(config: Partial<Config> = {}, known: string[] = []): SignalContext {
  return {
    config: { ...structuredClone(DEFAULT_CONFIG), ...config },
    resolveMentioned: (file) => {
      const rel = file.replace(/^\/repo\//, '');
      return known.includes(rel) ? rel : null;
    },
  };
}

export const fp = (before: string, after: string): EditFingerprint[] => [{ before, after }];
