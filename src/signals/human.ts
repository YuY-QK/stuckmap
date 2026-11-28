import { matchAbandon, matchCorrection } from './lexicon.js';
import type { Evidence, Incident, Signal } from './types.js';
import { agentFailure, editedFiles, ev, spread } from './util.js';

/**
 * S5 — after the agent edited files, the human pushed back: the next prompt starts
 * with a correction ("不对", "no, …", "revert"), or they interrupted the agent.
 * Blame is spread over the files edited before the pushback (1/√n each).
 */
export const humanCorrection: Signal = {
  id: 'human_correction',
  detect(ep, ctx) {
    const evidence: Evidence[] = [];
    let files: string[] = [];

    if (ep.interruptedAfter !== undefined) {
      const before = editedFiles(ep, ep.interruptedAfter);
      if (before.length) {
        files = before;
        evidence.push(ev('note', 'the user interrupted the agent'));
      }
    }
    if (ep.nextPrompt && matchCorrection(ep.nextPrompt, ctx.config.lexicon.correction)) {
      const all = editedFiles(ep);
      if (all.length) {
        files = [...new Set([...files, ...all])];
        evidence.push(ev('human', ep.nextPrompt));
      }
    }
    if (files.length === 0) return [];
    const units = spread(files.length);
    return files.map((file) => ({ signal: 'human_correction' as const, file, units, t: ep.endedAt, evidence }));
  },
};

/** S6 — the user refused an edit or write to this file. */
export const permissionDenied: Signal = {
  id: 'permission_denied',
  detect(ep) {
    return ep.calls
      .filter((c) => c.denied)
      .flatMap((c) =>
        c.rel.map((file) => ({
          signal: 'permission_denied' as const,
          file,
          units: 1,
          t: c.call.t,
          evidence: [ev('note', `${c.call.rawName} was denied by the user`), ...(c.result?.errorText ? [ev('human', c.result.errorText)] : [])],
        })),
      );
  },
};

/**
 * S7 — the work was dropped: the next prompt gives up ("算了", "forget it",
 * "try a different approach"), or the session ended on a run of failures.
 */
export const abandon: Signal = {
  id: 'abandon',
  detect(ep, ctx) {
    let evidence: Evidence | null = null;
    if (ep.nextPrompt) {
      if (matchCorrection(ep.nextPrompt, ctx.config.lexicon.correction)) return []; // counted as a correction
      if (matchAbandon(ep.nextPrompt, ctx.config.lexicon.abandon)) evidence = ev('human', ep.nextPrompt);
    } else if (ep.isLastInSession && !ep.isSubagent) {
      const tail = ep.calls.filter((c) => c.result).slice(-2);
      if (tail.length === 2 && tail.every(agentFailure)) evidence = ev('note', 'the session ended right after repeated failures');
    }
    if (!evidence) return [];

    const edited = editedFiles(ep);
    const files = edited.length ? edited : ep.touched;
    if (files.length === 0) return [];
    const units = spread(files.length);
    const out: Incident[] = files.map((file) => ({ signal: 'abandon', file, units, t: ep.endedAt, evidence: [evidence!] }));
    return out;
  },
};
