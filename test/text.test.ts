import { describe, expect, it } from 'vitest';
import { excerpt, redact, REDACTED } from '../src/privacy/redact.js';
import { matchAbandon, matchCorrection } from '../src/signals/lexicon.js';
import { extractPaths } from '../src/signals/path-extract.js';
import { globToRegExp } from '../src/core/scope.js';

describe('lexicon', () => {
  it.each([
    ['不对，应该用整数', '不对'],
    ['还是不行', '还是不行'],
    ['No, use the other helper', 'no'],
    ['nope', 'nope'],
    ["That's not what I asked", "that's not"],
    ['tests still failing after your change', 'still failing'],
    ['please revert that', 'revert'],
  ])('correction: %s', (text, term) => {
    expect(matchCorrection(text)).toBe(term);
  });

  it.each(['Now add pagination', 'nothing else to do?', 'Notice the bug in auth', 'stopwatch component please', '不错，继续'])(
    'not a correction: %s',
    (text) => {
      expect(matchCorrection(text)).toBeNull();
    },
  );

  it.each([
    ['算了，先做别的', '算了'],
    ['never mind', 'never mind'],
    ["Let's try a different approach", "let's try a different approach"],
    ['forget it', 'forget it'],
  ])('abandon: %s', (text, term) => {
    expect(matchAbandon(text)).toBe(term);
  });
});

describe('extractPaths', () => {
  it('finds paths in common error formats', () => {
    const text = [
      'Traceback (most recent call last):',
      '  File "app/models.py", line 41, in save',
      'src/index.ts(12,5): error TS2345: Argument of type',
      '    at Object.<anonymous> (/home/me/proj/src/server.js:10:15)',
      ' FAIL  test/api.test.ts > GET /users',
      'error[E0308]: mismatched types\n --> src/main.rs:4:18',
      './cmd/root.go:22:3: undefined: foo',
      'tests/test_auth.py::test_login FAILED',
    ].join('\n');
    expect(extractPaths(text).sort()).toEqual(
      [
        'app/models.py',
        'src/index.ts',
        '/home/me/proj/src/server.js',
        'test/api.test.ts',
        'src/main.rs',
        'cmd/root.go',
        'tests/test_auth.py',
      ].sort(),
    );
  });

  it('returns nothing for plain messages', () => {
    expect(extractPaths('Exit code 1\nnpm ERR! missing script: build')).toEqual([]);
  });
});

describe('globToRegExp', () => {
  it.each([
    ['**/node_modules/**', 'node_modules/a/b.js', true],
    ['**/node_modules/**', 'pkg/node_modules/a.js', true],
    ['**/*.lock', 'Cargo.lock', true],
    ['*.snap', 'src/__snapshots__/a.snap', true],
    ['generated/**', 'generated/x.ts', true],
    ['generated/**', 'src/generated/x.ts', false],
    ['src/*.ts', 'src/a/b.ts', false],
  ])('%s vs %s', (glob, file, expected) => {
    expect(globToRegExp(glob).test(file)).toBe(expected);
  });
});

describe('redact', () => {
  // Built at runtime so no secret-shaped literal sits in the repo.
  const fake = {
    anthropic: `sk-ant-api03-${'A1b2C3d4'.repeat(4)}`,
    github: `ghp_${'Zx9Yw8Vu7Ts6'.repeat(3)}`,
    aws: `AKIA${'QWERTYUIOPASDFGH'}`,
    jwt: `eyJhbGciOiJIUzI1NiJ9.${'eyJzdWIiOiIxMjM0In0'}.${'c2lnbmF0dXJlLXZhbHVl'}`,
  };

  it('removes known token formats, credentials in URLs, emails and private IPs', () => {
    const text = [
      `ANTHROPIC_API_KEY=${fake.anthropic}`,
      `token ${fake.github}`,
      `aws ${fake.aws}`,
      `Authorization: Bearer ${fake.jwt}`,
      'password: "hunter2hunter2"',
      'postgres://admin:s3cretpw@db.internal:5432/app',
      'mail dev@example.com from 192.168.1.20',
    ].join('\n');
    const out = redact(text, '/home/tester');
    for (const secret of [...Object.values(fake), 'hunter2hunter2', 's3cretpw', 'dev@example.com', '192.168.1.20']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain(REDACTED);
  });

  it('removes high-entropy blobs but keeps ordinary text, paths and hashes of low entropy', () => {
    const blob = 'q8Zr3LmP0vXy7TbN2kWc5HgJ9sDf4AeR6uYi1OoQ';
    const out = redact(`key=${blob} at src/billing/proration.ts and aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`, '/home/tester');
    expect(out).not.toContain(blob);
    expect(out).toContain('src/billing/proration.ts');
    expect(out).toContain('a'.repeat(36));
  });

  it('replaces the home directory with ~', () => {
    expect(redact('/home/tester/proj/a.ts', '/home/tester')).toBe('~/proj/a.ts');
  });

  it('excerpt truncates after redacting', () => {
    expect(excerpt('x'.repeat(500), 20)).toHaveLength(20);
  });
});
