import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export interface JsonlStats {
  lines: number;
  malformed: number;
}

/** Stream a JSONL file line by line. Malformed lines are counted and skipped. */
export async function* readJsonl(
  file: string,
  stats: JsonlStats = { lines: 0, malformed: 0 },
): AsyncGenerator<Record<string, unknown>> {
  const rl = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    stats.lines++;
    try {
      const value: unknown = JSON.parse(line);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        yield value as Record<string, unknown>;
      } else {
        stats.malformed++;
      }
    } catch {
      stats.malformed++;
    }
  }
}
