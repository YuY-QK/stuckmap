/**
 * Pull file paths out of tool output: stack traces, compiler errors, test
 * runner summaries. Candidates are loose on purpose — the caller keeps only
 * paths that resolve to real files of the repository.
 */
const FILE = String.raw`(?:[A-Za-z]:[\\/]|~?/)?(?:[\w@.~+-]+[\\/])*[\w@.+-]+\.[A-Za-z][A-Za-z0-9]{0,5}`;

const PATTERNS: RegExp[] = [
  // Python: File "src/app.py", line 12
  /File "([^"]+)", line \d+/g,
  // path:line[:col]  (Node/TS stacks, Go, Rust "-->", ESLint, pytest short)
  new RegExp(String.raw`(${FILE}):\d+(?::\d+)?`, 'g'),
  // tsc / MSBuild: path(line,col)
  new RegExp(String.raw`(${FILE})\(\d+,\d+\)`, 'g'),
  // Test runner headers: FAIL src/a.test.ts, ❯ test/b.spec.ts, ERROR tests/x.py
  new RegExp(String.raw`^\s*(?:FAIL|ERROR|FAILED|✗|×|❯|✕)\s+(${FILE})`, 'gm'),
  // pytest: tests/test_x.py::test_name FAILED
  new RegExp(String.raw`(${FILE})::\w+`, 'g'),
];

export function extractPaths(text: string, limit = 20): string[] {
  const found: string[] = [];
  for (const re of PATTERNS) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      const p = m[1]!.replace(/^\.[\\/]/, '');
      if (!found.includes(p)) found.push(p);
      if (found.length >= limit) return found;
    }
  }
  return found;
}
