import type { ScopedCall, ScopedEpisode } from '../core/scope.js';
import { excerpt } from '../privacy/redact.js';
import type { Evidence } from './types.js';

export const INTERRUPT_MARK = '[Request interrupted by user';

export function ev(kind: Evidence['kind'], text: string, max = 300): Evidence {
  return { kind, text: excerpt(text, max) };
}

export const isEditCall = (c: ScopedCall): boolean => c.call.category === 'edit' || c.call.category === 'write';

export const succeeded = (c: ScopedCall): boolean => !c.denied && c.result?.ok === true;

/** A failure caused by the agent's work — not a denial or the user hitting Esc. */
export function agentFailure(c: ScopedCall): boolean {
  if (c.denied || !c.result || c.result.ok) return false;
  return !(c.result.errorText ?? '').includes(INTERRUPT_MARK);
}

/** Files of attempted (non-denied) edits, in first-edit order; optionally only calls before `limit`. */
export function editedFiles(ep: ScopedEpisode, limit = ep.calls.length): string[] {
  const files: string[] = [];
  for (const c of ep.calls.slice(0, limit)) {
    if (isEditCall(c) && !c.denied) for (const f of c.rel) if (!files.includes(f)) files.push(f);
  }
  return files;
}

/** Spread one unit of blame over n files (1/√n each), rounded for stable output. */
export function spread(n: number): number {
  return Math.round((1 / Math.sqrt(Math.max(1, n))) * 1000) / 1000;
}
