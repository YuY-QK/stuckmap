import type { ScopedEpisode } from '../core/scope.js';
import { editMiss } from './edit-miss.js';
import { editRevert, editThrash } from './edit-thrash.js';
import { abandon, humanCorrection, permissionDenied } from './human.js';
import { searchFlail } from './search-flail.js';
import { shellFail } from './shell-fail.js';
import type { Incident, Signal, SignalContext } from './types.js';

export const SIGNALS: Signal[] = [
  editMiss,
  editThrash,
  editRevert,
  searchFlail,
  shellFail,
  humanCorrection,
  permissionDenied,
  abandon,
];

/**
 * Run every signal. Disabled signals are still recorded and only zero-weighted at
 * scoring time, so re-enabling one later doesn't lose the cached history.
 */
export function detectIncidents(ep: ScopedEpisode, ctx: SignalContext): Incident[] {
  return SIGNALS.flatMap((s) => s.detect(ep, ctx));
}

export * from './types.js';
