import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_WEIGHTS, SIGNAL_IDS, type SignalId } from './signals/types.js';

export interface Config {
  since: string;
  weights: Record<SignalId, number>;
  disable: SignalId[];
  ignore: string[];
  lexicon: { correction: string[]; abandon: string[] };
  /** Files touched in fewer episodes are hidden from the ranking (still in JSON with --all). */
  minExposure: number;
  /** Bayesian smoothing strength (docs/design.md §2.3). */
  alpha: number;
  /** Reads/searches before a first edit that count as "search flail". */
  flailThreshold: number;
}

export const DEFAULT_IGNORE = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/build/**',
  '**/.next/**',
  '**/coverage/**',
  '**/__pycache__/**',
  '**/.venv/**',
  '**/vendor/**',
  '**/*.lock',
  '**/package-lock.json',
  '**/pnpm-lock.yaml',
  '**/*.min.js',
  '**/*.map',
];

export const DEFAULT_CONFIG: Config = {
  since: '90d',
  weights: { ...DEFAULT_WEIGHTS },
  disable: [],
  ignore: [],
  lexicon: { correction: [], abandon: [] },
  minExposure: 2,
  alpha: 3,
  flailThreshold: 6,
};

export const CONFIG_FILE = 'stuckmap.config.json';

function fail(file: string, msg: string): never {
  throw new Error(`${file}: ${msg}`);
}

function strings(file: string, key: string, v: unknown): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) fail(file, `"${key}" must be an array of strings`);
  return v as string[];
}

function positive(file: string, key: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) fail(file, `"${key}" must be a non-negative number`);
  return v;
}

function signalId(file: string, key: string, v: string): SignalId {
  if (!(SIGNAL_IDS as readonly string[]).includes(v)) {
    fail(file, `unknown signal "${v}" in "${key}" (known: ${SIGNAL_IDS.join(', ')})`);
  }
  return v as SignalId;
}

/** Load `stuckmap.config.json` from the repo root (or an explicit path) over the defaults. */
export function loadConfig(repoRoot: string | null, explicit?: string): Config {
  const file = explicit ? path.resolve(explicit) : repoRoot ? path.join(repoRoot, CONFIG_FILE) : null;
  const cfg: Config = structuredClone(DEFAULT_CONFIG);
  if (!file || !existsSync(file)) {
    if (explicit) throw new Error(`Config file not found: ${file}`);
    return cfg;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    fail(file, `invalid JSON (${err instanceof Error ? err.message : String(err)})`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(file, 'must contain a JSON object');
  const r = raw as Record<string, unknown>;

  if (r.since !== undefined) {
    if (typeof r.since !== 'string') fail(file, '"since" must be a string like "30d"');
    cfg.since = r.since;
  }
  if (r.weights !== undefined) {
    if (!r.weights || typeof r.weights !== 'object') fail(file, '"weights" must be an object');
    for (const [k, v] of Object.entries(r.weights)) cfg.weights[signalId(file, 'weights', k)] = positive(file, `weights.${k}`, v);
  }
  if (r.disable !== undefined) cfg.disable = strings(file, 'disable', r.disable).map((s) => signalId(file, 'disable', s));
  if (r.ignore !== undefined) cfg.ignore = strings(file, 'ignore', r.ignore);
  if (r.lexicon !== undefined) {
    const lex = r.lexicon as Record<string, unknown>;
    if (!lex || typeof lex !== 'object') fail(file, '"lexicon" must be an object');
    if (lex.correction !== undefined) cfg.lexicon.correction = strings(file, 'lexicon.correction', lex.correction);
    if (lex.abandon !== undefined) cfg.lexicon.abandon = strings(file, 'lexicon.abandon', lex.abandon);
  }
  if (r.minExposure !== undefined) cfg.minExposure = positive(file, 'minExposure', r.minExposure);
  if (r.alpha !== undefined) cfg.alpha = positive(file, 'alpha', r.alpha);
  if (r.flailThreshold !== undefined) cfg.flailThreshold = positive(file, 'flailThreshold', r.flailThreshold);
  return cfg;
}
