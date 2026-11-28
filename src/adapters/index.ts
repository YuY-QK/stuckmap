import type { AgentKind } from '../core/schema.js';
import { claudeCode } from './claude-code.js';
import { codex } from './codex.js';
import type { Adapter } from './types.js';

/** Registered adapters. */
export const adapters: Adapter[] = [claudeCode, codex];

export const ADAPTER_NAMES: Partial<Record<AgentKind, string>> = Object.fromEntries(
  adapters.map((a) => [a.kind, a.displayName]),
);

export function selectAdapters(kinds?: string[]): Adapter[] {
  if (!kinds || kinds.length === 0) return adapters;
  const unknown = kinds.filter((k) => !adapters.some((a) => a.kind === k));
  if (unknown.length > 0) {
    const known = adapters.map((a) => a.kind).join(', ');
    throw new Error(`Unknown or not-yet-supported agent: ${unknown.join(', ')} (supported: ${known})`);
  }
  return adapters.filter((a) => kinds.includes(a.kind as AgentKind));
}

export type { Adapter } from './types.js';
