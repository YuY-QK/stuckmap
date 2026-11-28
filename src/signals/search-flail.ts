import type { ScopedCall } from '../core/scope.js';
import type { Incident, Signal } from './types.js';
import { ev, isEditCall, succeeded } from './util.js';

/** Shell commands that are really reads or searches (common with Codex-style agents). */
const SHELL_LOOKUP = /^\s*(?:cd\s+\S+\s*&&\s*)?(cat|head|tail|less|more|sed\s+-n|grep|egrep|rg|ag|ack|find|fd|ls|tree|wc)\b/;

export function isLookup(c: ScopedCall): boolean {
  const cat = c.call.category;
  if (cat === 'read' || cat === 'search') return true;
  return cat === 'shell' && SHELL_LOOKUP.test(c.call.command ?? '');
}

export const EMPTY_SEARCH_THRESHOLD = 2;

/**
 * S3 — before the first successful edit of a file, the agent did ≥N reads/searches
 * (or ≥2 searches came back empty): it struggled to find its way to this file.
 */
export const searchFlail: Signal = {
  id: 'search_flail',
  detect(ep, ctx) {
    const out: Incident[] = [];
    const edited = new Set<string>();
    let lookups = 0;
    let empty = 0;
    for (const c of ep.calls) {
      if (isLookup(c)) {
        lookups++;
        if (c.result?.noMatches) empty++;
        continue;
      }
      if (!isEditCall(c) || !succeeded(c)) continue;
      const fresh = c.rel.filter((f) => !edited.has(f));
      fresh.forEach((f) => edited.add(f));
      if (fresh.length === 0) continue;
      if (lookups >= ctx.config.flailThreshold || empty >= EMPTY_SEARCH_THRESHOLD) {
        for (const file of fresh) {
          out.push({
            signal: 'search_flail',
            file,
            units: 1,
            t: c.call.t,
            evidence: [ev('note', `${lookups} reads/searches (${empty} empty) before the first edit`)],
          });
        }
      }
      lookups = 0;
      empty = 0;
    }
    return out;
  },
};
