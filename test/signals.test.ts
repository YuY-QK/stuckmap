import { describe, expect, it } from 'vitest';
import { editMiss } from '../src/signals/edit-miss.js';
import { editRevert, editThrash } from '../src/signals/edit-thrash.js';
import { abandon, humanCorrection, permissionDenied } from '../src/signals/human.js';
import { weightOf } from '../src/scoring/score.js';
import { detectIncidents } from '../src/signals/index.js';
import { searchFlail } from '../src/signals/search-flail.js';
import { errorSignature, shellFail } from '../src/signals/shell-fail.js';
import { context, episode, fp } from './episode-builder.js';

const summary = (incs: { file: string; units: number }[]) => incs.map((i) => [i.file, i.units]);

describe('edit_miss', () => {
  it('fires on failed edits, not on denials, interrupts or the read-first guard', () => {
    const ep = episode([
      { cat: 'edit', files: ['a.ts'], error: 'String to replace not found in file.' },
      { cat: 'write', files: ['b.ts'], error: 'File has not been read yet. Read it first before writing to it.' },
      { cat: 'edit', files: ['c.ts'], error: 'rejected', denied: true },
      { cat: 'edit', files: ['d.ts'], error: '[Request interrupted by user for tool use]' },
      { cat: 'read', files: ['e.ts'], error: 'File does not exist.' },
    ]);
    const incs = editMiss.detect(ep, context());
    expect(summary(incs)).toEqual([['a.ts', 1]]);
    expect(incs[0]!.evidence[0]!.text).toContain('String to replace not found');
  });
});

describe('edit_thrash / edit_revert', () => {
  it('needs at least 3 successful edits and adds a unit per extra edit', () => {
    const two = episode([
      { cat: 'edit', files: ['a.ts'], fp: fp('1', '2') },
      { cat: 'edit', files: ['a.ts'], fp: fp('2', '3') },
    ]);
    expect(editThrash.detect(two, context())).toEqual([]);
    const five = episode(
      ['1', '2', '3', '4', '5'].map((x, i) => ({ cat: 'edit' as const, files: ['a.ts'], fp: fp(x, `${x}${i}`) })),
    );
    expect(summary(editThrash.detect(five, context()))).toEqual([['a.ts', 3]]);
  });

  it('ignores failed edits when counting', () => {
    const ep = episode([
      { cat: 'edit', files: ['a.ts'], fp: fp('1', '2') },
      { cat: 'edit', files: ['a.ts'], fp: fp('x', 'y'), error: 'not found' },
      { cat: 'edit', files: ['a.ts'], fp: fp('2', '3') },
    ]);
    expect(editThrash.detect(ep, context())).toEqual([]);
  });

  it('detects an edit that puts back replaced text, once per file', () => {
    const ep = episode([
      { cat: 'edit', files: ['a.ts'], fp: fp('old', 'new') },
      { cat: 'edit', files: ['a.ts'], fp: fp('new', 'old') },
      { cat: 'edit', files: ['a.ts'], fp: fp('old', 'new') },
      { cat: 'edit', files: ['b.ts'], fp: fp('p', 'q') },
    ]);
    expect(summary(editRevert.detect(ep, context()))).toEqual([['a.ts', 1]]);
  });

  it('does not treat new-file writes as reverts', () => {
    const ep = episode([
      { cat: 'write', files: ['a.ts'], fp: fp('', 'v1') },
      { cat: 'write', files: ['a.ts'], fp: fp('', 'v1') },
    ]);
    expect(editRevert.detect(ep, context())).toEqual([]);
  });
});

describe('search_flail', () => {
  const lookups = (k: number) => Array.from({ length: k }, () => ({ cat: 'search' as const }));

  it('fires when the first edit of a file follows ≥ threshold lookups', () => {
    const ep = episode([...lookups(6), { cat: 'edit', files: ['a.ts'] }, ...lookups(2), { cat: 'edit', files: ['b.ts'] }]);
    expect(summary(searchFlail.detect(ep, context()))).toEqual([['a.ts', 1]]);
  });

  it('counts shell reads as lookups and fires on two empty searches', () => {
    const ep = episode([
      { cat: 'shell', command: 'rg -n prorate src' },
      { cat: 'search', noMatches: true },
      { cat: 'search', noMatches: true },
      { cat: 'edit', files: ['a.ts'] },
    ]);
    expect(summary(searchFlail.detect(ep, context()))).toEqual([['a.ts', 1]]);
  });

  it('respects the configured threshold and only counts first edits', () => {
    const ep = episode([...lookups(3), { cat: 'edit', files: ['a.ts'] }, ...lookups(9), { cat: 'edit', files: ['a.ts'] }]);
    expect(summary(searchFlail.detect(ep, context({ flailThreshold: 3 })))).toEqual([['a.ts', 1]]);
    expect(searchFlail.detect(ep, context())).toEqual([]);
  });
});

describe('shell_fail', () => {
  const trace = 'Exit code 1\nTypeError: x is undefined\n    at run (/repo/src/a.ts:3:9)\n    at /repo/node_modules/lib/i.js:1:1';

  it('blames repo files named in the error output', () => {
    const ep = episode([{ cat: 'test', command: 'pnpm test', error: trace }]);
    expect(summary(shellFail.detect(ep, context({}, ['src/a.ts'])))).toEqual([['src/a.ts', 1]]);
  });

  it('weighs a repeated failure 1.5× and caps incidents per file', () => {
    const ep = episode(Array.from({ length: 5 }, () => ({ cat: 'test' as const, command: 'pnpm test', error: trace })));
    expect(summary(shellFail.detect(ep, context({}, ['src/a.ts'])))).toEqual([
      ['src/a.ts', 1],
      ['src/a.ts', 1.5],
      ['src/a.ts', 1.5],
    ]);
  });

  it('falls back to the last edited file, and skips failures with nothing to blame', () => {
    const noPath = 'Exit code 2\nsomething broke';
    expect(shellFail.detect(episode([{ cat: 'shell', command: 'make', error: noPath }]), context())).toEqual([]);
    const ep = episode([
      { cat: 'edit', files: ['x.ts'] },
      { cat: 'edit', files: ['y.ts'] },
      { cat: 'shell', command: 'make', error: noPath },
    ]);
    expect(summary(shellFail.detect(ep, context()))).toEqual([['y.ts', 1]]);
  });

  it('ignores denied and interrupted commands', () => {
    const ep = episode([
      { cat: 'shell', command: 'rm -rf build', error: 'rejected', denied: true, files: [] },
      { cat: 'test', command: 'pnpm test', error: `${trace}\n[Request interrupted by user]` },
    ]);
    expect(shellFail.detect(ep, context({}, ['src/a.ts']))).toEqual([]);
  });

  it('normalizes error signatures', () => {
    expect(errorSignature('Exit code 1\n\n  FAIL at line 12 col 3')).toBe('FAIL at line # col #');
  });
});

describe('human_correction', () => {
  const edits = [
    { cat: 'edit' as const, files: ['a.ts'] },
    { cat: 'edit' as const, files: ['b.ts'] },
    { cat: 'edit' as const, files: ['c.ts'] },
    { cat: 'edit' as const, files: ['d.ts'] },
  ];

  it('spreads blame over the edited files when the next prompt corrects', () => {
    const incs = humanCorrection.detect(episode(edits, { nextPrompt: 'No, that broke the tests' }), context());
    expect(summary(incs)).toEqual([
      ['a.ts', 0.5],
      ['b.ts', 0.5],
      ['c.ts', 0.5],
      ['d.ts', 0.5],
    ]);
    expect(incs[0]!.evidence[0]).toEqual({ kind: 'human', text: 'No, that broke the tests' });
  });

  it('blames only edits made before an interrupt', () => {
    const incs = humanCorrection.detect(episode(edits, { interruptedAfter: 1, nextPrompt: 'continue' }), context());
    expect(summary(incs)).toEqual([['a.ts', 1]]);
  });

  it('needs edits, and a correction at the start of the prompt', () => {
    expect(humanCorrection.detect(episode([{ cat: 'read', files: ['a.ts'] }], { nextPrompt: '不对' }), context())).toEqual([]);
    const late = 'Please add a new endpoint for invoices. ' + 'x'.repeat(60) + ' this is wrong';
    expect(humanCorrection.detect(episode(edits, { nextPrompt: late }), context())).toEqual([]);
  });

  it('supports custom lexicon terms', () => {
    const ep = episode(edits.slice(0, 1), { nextPrompt: '跑不起来啊' });
    expect(humanCorrection.detect(ep, context())).toEqual([]);
    const cfg = context({ lexicon: { correction: ['跑不起来'], abandon: [] } });
    expect(summary(humanCorrection.detect(ep, cfg))).toEqual([['a.ts', 1]]);
  });
});

describe('permission_denied', () => {
  it('fires per denied file', () => {
    const ep = episode([
      { cat: 'write', files: ['a.ts'], error: "The user doesn't want to proceed", denied: true },
      { cat: 'write', files: ['b.ts'] },
    ]);
    expect(summary(permissionDenied.detect(ep, context()))).toEqual([['a.ts', 1]]);
  });
});

describe('abandon', () => {
  it('fires when the next prompt gives up', () => {
    const ep = episode([{ cat: 'edit', files: ['a.ts'] }], { nextPrompt: 'forget it, let us do the docs' });
    expect(summary(abandon.detect(ep, context()))).toEqual([['a.ts', 1]]);
  });

  it('falls back to touched files when nothing was edited', () => {
    const ep = episode([{ cat: 'read', files: ['a.ts'] }, { cat: 'read', files: ['b.ts'] }], { nextPrompt: '算了' });
    expect(summary(abandon.detect(ep, context()))).toEqual([
      ['a.ts', 0.707],
      ['b.ts', 0.707],
    ]);
  });

  it('fires when the session ends on repeated failures', () => {
    const ep = episode(
      [
        { cat: 'edit', files: ['a.ts'] },
        { cat: 'test', command: 'pytest', error: 'Exit code 1' },
        { cat: 'test', command: 'pytest', error: 'Exit code 1' },
      ],
      { isLastInSession: true },
    );
    expect(summary(abandon.detect(ep, context()))).toEqual([['a.ts', 1]]);
    expect(abandon.detect({ ...ep, isSubagent: true }, context())).toEqual([]);
  });

  it('defers to human_correction when the prompt is a correction', () => {
    const ep = episode([{ cat: 'edit', files: ['a.ts'] }], { nextPrompt: '不对，算了' });
    expect(abandon.detect(ep, context())).toEqual([]);
  });
});

describe('detectIncidents', () => {
  it('records disabled signals too (they are zero-weighted when scoring)', () => {
    const ep = episode([{ cat: 'edit', files: ['a.ts'], error: 'not found' }]);
    const cfg = context({ disable: ['edit_miss'] });
    expect(detectIncidents(ep, cfg).map((i) => i.signal)).toEqual(['edit_miss']);
    expect(weightOf(cfg.config, 'edit_miss', 1)).toBe(0);
  });
});
