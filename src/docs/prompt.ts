import type { EvidencePack } from './evidence.js';

/**
 * The prompt sent to the user's chosen model, and strict parsing of its answer.
 * The model must cite evidence ids; notes without valid citations are dropped,
 * so nothing generic ("write clean code") can slip into AGENTS.md.
 */
export const MAX_NOTES_PER_FILE = 4;
export const MAX_NOTE_CHARS = 280;

export function buildPrompt(packs: EvidencePack[], repoName: string): string {
  const lines: string[] = [
    `You are writing short guidance for AI coding agents working in the repository "${repoName}".`,
    'Below is evidence, extracted from real agent session logs, of where agents repeatedly got stuck:',
    'failed edits, failing commands, users correcting or interrupting the agent, and similar.',
    '',
    'For each file, write at most 4 notes that would have prevented these incidents.',
    'Rules:',
    '- Only state facts the evidence supports. Cite the evidence ids each note relies on.',
    '- Be specific to this file: names, commands, constraints, gotchas. No generic advice.',
    '- Each note is one or two short sentences (max 280 characters), imperative voice.',
    '- If the evidence does not support a useful note for a file, return no notes for it.',
    '- Write notes in the language most of the evidence and tasks are written in.',
    '- Do not use any tools. Do not read files. Answer from the evidence only.',
    '',
    'Answer with JSON only, no prose, in exactly this shape:',
    '{"files":[{"file":"<path>","notes":[{"text":"<note>","evidence":["E1","E4"]}]}]}',
    '',
    '<evidence>',
  ];
  for (const p of packs) {
    lines.push(`## ${p.file}  (stuck score ${p.score}, friction ${p.raw} over ${p.exposure} episodes)`);
    for (const it of p.items) {
      lines.push(`[${it.id}] ${it.label} · ${it.t.slice(0, 10)}${it.task ? ` · task: ${oneLine(it.task, 160)}` : ''}`);
      for (const e of it.evidence) lines.push(`    ${e.kind}: ${oneLine(e.text, 300)}`);
    }
    lines.push('');
  }
  lines.push('</evidence>');
  return lines.join('\n');
}

function oneLine(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

export interface Note {
  text: string;
  evidence: string[];
}

export interface FileNotes {
  file: string;
  notes: Note[];
}

export interface ParseResult {
  files: FileNotes[];
  /** Notes dropped for missing/invalid citations or unknown files. */
  dropped: number;
}

/** Pull the JSON object out of a model answer (tolerates code fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The model answer contains no JSON object.');
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch (err) {
    throw new Error(`The model answer is not valid JSON (${err instanceof Error ? err.message : String(err)}).`);
  }
}

export function parseResponse(text: string, packs: EvidencePack[]): ParseResult {
  const json = extractJson(text) as { files?: unknown };
  if (!json || !Array.isArray(json.files)) throw new Error('The model answer has no "files" array.');
  const byFile = new Map(packs.map((p) => [p.file, new Set(p.items.map((i) => i.id))]));
  const out = new Map<string, Note[]>();
  let dropped = 0;

  for (const entry of json.files as unknown[]) {
    const e = (entry ?? {}) as { file?: unknown; notes?: unknown };
    const file = typeof e.file === 'string' ? e.file.replace(/^`|`$/g, '').trim() : '';
    const ids = byFile.get(file);
    const notes = Array.isArray(e.notes) ? e.notes : [];
    if (!ids) {
      dropped += notes.length;
      continue;
    }
    const kept = out.get(file) ?? [];
    for (const n of notes as unknown[]) {
      const note = (n ?? {}) as { text?: unknown; evidence?: unknown };
      const raw = typeof note.text === 'string' ? note.text.replace(/\s+/g, ' ').trim() : '';
      const cites = (Array.isArray(note.evidence) ? note.evidence : [])
        .map((c) => String(c).trim().replace(/^#/, ''))
        .map((c) => (/^\d+$/.test(c) ? `E${c}` : c.toUpperCase()))
        .filter((c) => ids.has(c));
      if (!raw || cites.length === 0 || kept.length >= MAX_NOTES_PER_FILE) {
        dropped++;
        continue;
      }
      const textOut = raw.length <= MAX_NOTE_CHARS ? raw : `${raw.slice(0, MAX_NOTE_CHARS - 1)}…`;
      kept.push({ text: textOut, evidence: [...new Set(cites)] });
    }
    out.set(file, kept);
  }

  // Keep the ranking order of the packs.
  const files = packs.map((p) => ({ file: p.file, notes: out.get(p.file) ?? [] })).filter((f) => f.notes.length > 0);
  return { files, dropped };
}
