import { extractPaths } from './path-extract.js';
import type { Incident, Signal } from './types.js';
import { agentFailure, ev, isEditCall, succeeded } from './util.js';

export const MAX_FILES_PER_FAILURE = 5;
export const MAX_PER_FILE_PER_EPISODE = 3;
/** A failure repeating one already seen in this episode weighs 1.5× (2 → 3 with default weights). */
export const REPEAT_UNITS = 1.5;

/** Normalized first meaningful line of an error, used to spot the same failure repeating. */
export function errorSignature(text: string): string {
  const line =
    text
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l && !/^exit code \d+$/i.test(l)) ?? '';
  return line.replace(/\d+/g, '#').slice(0, 120);
}

/**
 * S4 — a shell/test command failed. Blame goes to repo files named in the error
 * output; when none are named, to the file most recently edited in the episode.
 */
export const shellFail: Signal = {
  id: 'shell_fail',
  detect(ep, ctx) {
    const out: Incident[] = [];
    const seen = new Set<string>();
    const perFile = new Map<string, number>();
    let lastEdited: string | undefined;

    for (const c of ep.calls) {
      if (isEditCall(c) && succeeded(c) && c.rel.length) lastEdited = c.rel[c.rel.length - 1];
      const cat = c.call.category;
      if ((cat !== 'shell' && cat !== 'test') || !agentFailure(c)) continue;

      const text = c.result?.errorText ?? '';
      let files = extractPaths(text)
        .map((p) => ctx.resolveMentioned(p, c.cwd))
        .filter((f): f is string => f !== null);
      files = [...new Set(files)].slice(0, MAX_FILES_PER_FAILURE);
      if (files.length === 0 && lastEdited) files = [lastEdited];
      if (files.length === 0) continue;

      const sig = errorSignature(text);
      const repeated = sig !== '' && seen.has(sig);
      seen.add(sig);

      for (const file of files) {
        const n = perFile.get(file) ?? 0;
        if (n >= MAX_PER_FILE_PER_EPISODE) continue;
        perFile.set(file, n + 1);
        out.push({
          signal: 'shell_fail',
          file,
          units: repeated ? REPEAT_UNITS : 1,
          t: c.call.t,
          evidence: [ev('command', c.call.command ?? c.call.rawName, 160), ev('error', text)],
        });
      }
    }
    return out;
  },
};
