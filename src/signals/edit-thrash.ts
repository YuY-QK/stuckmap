import type { EditFingerprint } from '../core/schema.js';
import type { Incident, Signal } from './types.js';
import { ev, isEditCall, succeeded } from './util.js';

export const THRASH_MIN_EDITS = 3;

interface FileEdits {
  count: number;
  fps: EditFingerprint[];
  firstT: string;
  lastT: string;
  revertT?: string;
}

function editsByFile(ep: Parameters<Signal['detect']>[0]): Map<string, FileEdits> {
  const byFile = new Map<string, FileEdits>();
  for (const c of ep.calls) {
    if (!isEditCall(c) || !succeeded(c)) continue;
    for (const file of c.rel) {
      let fe = byFile.get(file);
      if (!fe) {
        fe = { count: 0, fps: [], firstT: c.call.t, lastT: c.call.t };
        byFile.set(file, fe);
      }
      fe.count++;
      fe.lastT = c.call.t;
      for (const fp of c.call.editFp ?? []) {
        // Undo: this edit puts back exactly what an earlier edit replaced.
        if (!fe.revertT && fp.after !== '' && fe.fps.some((prev) => prev.before === fp.after)) fe.revertT = c.call.t;
        fe.fps.push(fp);
      }
    }
  }
  return byFile;
}

/** S2a — the same file edited ≥3 times in one episode: +1 unit per edit beyond the second. */
export const editThrash: Signal = {
  id: 'edit_thrash',
  detect(ep) {
    const out: Incident[] = [];
    for (const [file, fe] of editsByFile(ep)) {
      if (fe.count < THRASH_MIN_EDITS) continue;
      out.push({
        signal: 'edit_thrash',
        file,
        units: fe.count - (THRASH_MIN_EDITS - 1),
        t: fe.lastT,
        evidence: [ev('edit', `${fe.count} successful edits to this file in one episode`)],
      });
    }
    return out;
  },
};

/** S2b — an edit that undoes an earlier edit in the same episode (back-and-forth). */
export const editRevert: Signal = {
  id: 'edit_revert',
  detect(ep) {
    const out: Incident[] = [];
    for (const [file, fe] of editsByFile(ep)) {
      if (!fe.revertT) continue;
      out.push({
        signal: 'edit_revert',
        file,
        units: 1,
        t: fe.revertT,
        evidence: [ev('edit', 'an edit restored text that an earlier edit in the same episode had replaced')],
      });
    }
    return out;
  },
};
