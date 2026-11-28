import type { Signal } from './types.js';
import { agentFailure, ev, isEditCall } from './util.js';

/** Claude Code's "read before you write" guard is protocol, not a misunderstanding of the file. */
const NOT_A_MISS = /has not been read yet|read it first before/i;

/** S1 — an edit failed (e.g. the text to replace isn't in the file): the agent's picture of the file was wrong. */
export const editMiss: Signal = {
  id: 'edit_miss',
  detect(ep) {
    return ep.calls
      .filter((c) => isEditCall(c) && agentFailure(c) && !NOT_A_MISS.test(c.result?.errorText ?? ''))
      .flatMap((c) =>
        c.rel.map((file) => ({
          signal: 'edit_miss' as const,
          file,
          units: 1,
          t: c.call.t,
          evidence: [ev('error', c.result?.errorText ?? `${c.call.rawName} failed`)],
        })),
      );
  },
};
