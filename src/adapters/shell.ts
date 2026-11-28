import path from 'node:path';
import type { ToolCategory } from '../core/schema.js';

/**
 * Understand shell commands well enough to classify them: agents like Codex
 * read and search files through the shell (`sed -n 1,80p a.ts`, `rg foo src`),
 * so a command can be a read, a search, a test run or something else.
 */
export const TEST_CMD_RE =
  /\b(pytest|py\.test|jest|vitest|mocha|ava|go test|cargo (nextest|test)|(npm|pnpm|yarn|bun)( run)? test|bun test|rspec|phpunit|mvn( \S+)* test|gradlew? test|tox|nox|ctest|dotnet test|mix test|deno test|playwright test)\b/;

const READ_CMDS = new Set(['cat', 'head', 'tail', 'nl', 'less', 'more', 'bat', 'wc', 'sed', 'awk']);
const SEARCH_CMDS = new Set(['rg', 'grep', 'egrep', 'ag', 'ack', 'find', 'fd', 'ls', 'tree']);
/** Flags of search tools that consume the next argument. */
const FLAG_WITH_VALUE = new Set(['-g', '--glob', '-t', '--type', '-T', '-e', '-f', '-m', '--max-count', '-A', '-B', '-C', '--context', '-name', '-iname', '-type', '-maxdepth', '-path']);

/** Minimal POSIX-ish tokenizer: whitespace, single/double quotes, backslash escapes. */
export function tokenize(cmd: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let has = false;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < cmd.length) cur += cmd[++i];
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (ch === '\\' && i + 1 < cmd.length) {
      cur += cmd[++i];
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) out.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (cur || has) out.push(cur);
  return out;
}

/** `["bash", "-lc", "cat a"]` → `cat a`; other argv → joined. */
export function argvToCommand(argv: string[]): string {
  if (argv.length >= 3 && /(^|\/)(ba|z|da)?sh$/.test(argv[0]!) && /^-\w*c$/.test(argv[1]!)) return argv.slice(2).join(' ');
  return argv.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ');
}

export interface ShellClass {
  category: ToolCategory;
  files: string[];
  query?: string;
}

function analyzeSegment(tokens: string[], dir: string): ShellClass | null {
  let i = 0;
  while (i < tokens.length && /^\w+=/.test(tokens[i]!)) i++; // env assignments
  const prog = tokens[i];
  if (!prog) return null;
  const name = path.basename(prog);
  const args = tokens.slice(i + 1);
  const at = (p: string) => (dir === '.' ? p : path.join(dir, p));

  if (READ_CMDS.has(name)) {
    if ((name === 'sed' || name === 'awk') && !(name === 'awk' || args.includes('-n'))) return { category: 'shell', files: [] };
    const positional: string[] = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (a.startsWith('-')) {
        if ((name === 'head' || name === 'tail') && (a === '-n' || a === '-c')) k++;
        continue;
      }
      positional.push(a);
    }
    const files = name === 'sed' || name === 'awk' ? positional.slice(1) : positional;
    return { category: 'read', files: files.filter((f) => !/^\d+$/.test(f)).map(at) };
  }

  if (SEARCH_CMDS.has(name)) {
    const positional: string[] = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (a.startsWith('-')) {
        if (FLAG_WITH_VALUE.has(a)) k++;
        continue;
      }
      positional.push(a);
    }
    const hasPattern = name === 'rg' || name === 'grep' || name === 'egrep' || name === 'ag' || name === 'ack';
    const query = hasPattern ? positional[0] : undefined;
    const paths = hasPattern ? positional.slice(1) : positional;
    return { category: 'search', files: paths.map(at), ...(query !== undefined && { query }) };
  }
  return null;
}

/**
 * Classify a shell command line. `cd x && …` prefixes shift the directory used to
 * resolve relative paths; pipelines are judged by their first command.
 */
export function classifyShell(cmd: string): ShellClass {
  if (TEST_CMD_RE.test(cmd)) return { category: 'test', files: [] };
  let dir = '.';
  let last: ShellClass | null = null;
  const files: string[] = [];
  for (const segment of cmd.split(/&&|;|\|\|/)) {
    const tokens = tokenize(segment.split('|')[0]!.trim());
    if (tokens[0] === 'cd') {
      dir = tokens[1] ? (path.isAbsolute(tokens[1]) ? tokens[1] : path.join(dir, tokens[1])) : '.';
      continue;
    }
    const cls = analyzeSegment(tokens, dir);
    if (cls) {
      last = cls;
      files.push(...cls.files);
    } else if (tokens.length) {
      last = { category: 'shell', files: [] };
    }
  }
  if (!last) return { category: 'shell', files: [] };
  return { ...last, files: [...new Set(files)] };
}
