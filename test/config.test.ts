import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, loadConfig } from '../src/config.js';
import { tmpDir } from './helpers.js';

function withConfig(body: string) {
  const dir = tmpDir();
  writeFileSync(path.join(dir, 'stuckmap.config.json'), body);
  return dir;
}

describe('loadConfig', () => {
  it('returns defaults when there is no config file', () => {
    expect(loadConfig(tmpDir())).toEqual(DEFAULT_CONFIG);
  });

  it('merges a partial config over the defaults', () => {
    const cfg = loadConfig(withConfig(JSON.stringify({ weights: { edit_miss: 10 }, ignore: ['gen/**'], alpha: 1 })));
    expect(cfg.weights.edit_miss).toBe(10);
    expect(cfg.weights.human_correction).toBe(5);
    expect(cfg.ignore).toEqual(['gen/**']);
    expect(cfg.alpha).toBe(1);
  });

  it.each([
    ['{not json', /invalid JSON/],
    ['[]', /must contain a JSON object/],
    ['{"weights":{"typo":1}}', /unknown signal "typo"/],
    ['{"disable":["nope"]}', /unknown signal "nope"/],
    ['{"alpha":-1}', /"alpha" must be a non-negative number/],
    ['{"ignore":"x"}', /"ignore" must be an array of strings/],
  ])('rejects %s', (body, error) => {
    expect(() => loadConfig(withConfig(body))).toThrow(error);
  });

  it('errors when an explicit --config file is missing', () => {
    expect(() => loadConfig(null, '/no/such/file.json')).toThrow(/Config file not found/);
  });
});
