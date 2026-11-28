import os from 'node:os';

/**
 * Redaction for any text stuckmap persists or prints (docs/design.md §5).
 * Errs on the side of over-redacting: a lost token in an error message costs
 * nothing, a leaked one costs a lot.
 */
export const REDACTED = '‹redacted›';

const PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, REDACTED],
  [/\bsk-ant-[A-Za-z0-9_-]{16,}/g, REDACTED],
  [/\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}/g, REDACTED],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/g, REDACTED],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/g, REDACTED],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, REDACTED],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, REDACTED],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, REDACTED],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, REDACTED],
  [/\b(bearer|token|basic)(\s+)[A-Za-z0-9._~+/-]{16,}=*/gi, `$1$2${REDACTED}`],
  [
    /\b((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*)(["']?)[^\s"',;]{6,}\2/gi,
    `$1${REDACTED}`,
  ],
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@/gi, `‹redacted-credentials›@`],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '‹email›'],
  [/\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g, '‹ip›'],
];

function entropy(s: string): number {
  const freq = new Map<string, number>();
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** Long, random-looking tokens (mixed letters and digits, high entropy). */
const TOKEN_RE = /[A-Za-z0-9+/_=-]{32,}/g;
function redactHighEntropy(text: string): string {
  return text.replace(TOKEN_RE, (tok) => {
    if (tok.includes('/') && /^[\w./-]+$/.test(tok) && tok.split('/').length > 2) return tok; // looks like a path
    const hasDigit = /\d/.test(tok);
    const hasLetter = /[A-Za-z]/.test(tok);
    return hasDigit && hasLetter && entropy(tok) >= 4.2 ? REDACTED : tok;
  });
}

export function redact(text: string, home: string = os.homedir()): string {
  let out = text;
  for (const [re, replacement] of PATTERNS) out = out.replace(re, replacement);
  out = redactHighEntropy(out);
  if (home && home !== '/') out = out.split(home).join('~');
  return out;
}

/** Redact, collapse whitespace runs, and cut to `max` characters for display / storage. */
export function excerpt(text: string, max = 300): string {
  const clean = redact(text).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}
