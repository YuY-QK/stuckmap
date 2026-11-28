import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Analysis } from '../analyze.js';
import { buildEvidencePacks, type EvidencePack } from '../docs/evidence.js';
import { complete, LLM_BACKENDS, type LlmBackend } from '../docs/llm.js';
import { buildPrompt, parseResponse, type FileNotes } from '../docs/prompt.js';
import { executeWrites, planWrites, type PlannedWrite } from '../docs/writer.js';
import { buildScanReport } from './scan.js';

export interface DocsOptions {
  top?: number;
  llm?: string;
  model?: string;
  /** Read the model answer from this file instead of calling a backend. */
  response?: string;
  /** Where --llm none writes the prompt (default stuckmap-docs-prompt.md). */
  promptOut?: string;
  target?: string;
  nested?: boolean;
  write?: boolean;
  now?: Date;
  /** Progress messages (stderr in the CLI). */
  log?: (msg: string) => void;
}

export type DocsResult =
  | { kind: 'nothing'; message: string }
  | { kind: 'prompt'; promptFile: string; packs: EvidencePack[] }
  | { kind: 'notes'; packs: EvidencePack[]; notes: FileNotes[]; dropped: number; writes: PlannedWrite[]; written: boolean };

export function parseBackend(value: string | undefined): LlmBackend {
  const v = value ?? 'claude-cli';
  if (!(LLM_BACKENDS as string[]).includes(v)) throw new Error(`--llm must be one of ${LLM_BACKENDS.join(', ')} (got "${v}")`);
  return v as LlmBackend;
}

export async function runDocs(a: Analysis, opts: DocsOptions = {}): Promise<DocsResult> {
  const log = opts.log ?? (() => {});
  const report = buildScanReport(a);
  const packs = buildEvidencePacks(a, report, opts.top ?? 5).filter((p) => p.items.length > 0);
  if (packs.length === 0) {
    return { kind: 'nothing', message: 'No ranked stuck files with evidence yet — nothing to write. Try `stuckmap scan --all`.' };
  }
  const prompt = buildPrompt(packs, path.basename(a.repo.id));

  let answer: string;
  if (opts.response) {
    answer = readFileSync(opts.response, 'utf8');
  } else {
    const backend = parseBackend(opts.llm);
    if (backend === 'none') {
      const promptFile = path.resolve(opts.promptOut ?? 'stuckmap-docs-prompt.md');
      writeFileSync(promptFile, `${prompt}\n`);
      return { kind: 'prompt', promptFile, packs };
    }
    const items = packs.reduce((n, p) => n + p.items.length, 0);
    log(
      `Sending ${items} redacted evidence item(s) for ${packs.length} file(s) (${(Buffer.byteLength(prompt) / 1024).toFixed(1)} KB) to ${backend === 'claude-cli' ? '`claude -p`' : '`codex exec`'}…`,
    );
    answer = await complete(backend, prompt, opts.model ? { model: opts.model } : {});
  }

  const { files, dropped } = parseResponse(answer, packs);
  if (files.length === 0) {
    throw new Error(
      `The model returned no usable notes${dropped ? ` (${dropped} dropped for missing or invalid evidence citations)` : ''}. Nothing was written.`,
    );
  }
  const date = (opts.now ?? new Date()).toISOString().slice(0, 10);
  const writes = planWrites(a.repo.toplevel, files, {
    ...(opts.target !== undefined && { target: opts.target }),
    nested: Boolean(opts.nested),
    date,
  });
  if (opts.write) executeWrites(writes);
  return { kind: 'notes', packs, notes: files, dropped, writes, written: Boolean(opts.write) };
}

export function formatDocs(result: DocsResult): string {
  if (result.kind === 'nothing') return result.message;
  if (result.kind === 'prompt') {
    return [
      `Wrote the prompt to ${result.promptFile}`,
      '',
      'Give it to any model (or your agent), save the JSON answer to a file, then run:',
      '  stuckmap docs --response <answer.json>            # preview',
      '  stuckmap docs --response <answer.json> --write    # write AGENTS.md',
    ].join('\n');
  }

  const out: string[] = [];
  const evidenceById = new Map(result.packs.flatMap((p) => p.items.map((i) => [i.id, i] as const)));
  out.push(`stuckmap docs · ${result.notes.reduce((n, f) => n + f.notes.length, 0)} note(s) for ${result.notes.length} file(s)`);
  if (result.dropped) out.push(`(${result.dropped} note(s) dropped: no valid evidence citation)`);
  out.push('');
  for (const f of result.notes) {
    out.push(f.file);
    for (const n of f.notes) {
      out.push(`  - ${n.text}`);
      const why = n.evidence.map((id) => {
        const it = evidenceById.get(id);
        return it ? `${id} ${it.label}` : id;
      });
      out.push(`      based on: ${why.join(', ')}`);
    }
    out.push('');
  }
  for (const w of result.writes) {
    const verb = result.written ? 'Updated' : w.before === null ? 'Would create' : 'Would update';
    out.push(`${verb} ${w.display}${w.before !== null && w.before.includes('<!-- stuckmap:begin -->') ? ' (replacing the previous stuckmap block)' : ''}`);
  }
  if (!result.written) out.push('', 'Dry run. Re-run with --write to apply.');
  return out.join('\n');
}
