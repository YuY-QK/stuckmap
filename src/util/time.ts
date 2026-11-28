/** Parse `--since` values: "30d", "12h", "2w", "90m", or an ISO date. Returns an ISO cutoff. */
export function parseSince(value: string, now: Date = new Date()): string {
  const rel = /^(\d+)\s*([mhdw])$/i.exec(value.trim());
  if (rel) {
    const n = Number(rel[1]);
    const unitMs = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }[rel[2]!.toLowerCase() as 'm' | 'h' | 'd' | 'w'];
    return new Date(now.getTime() - n * unitMs).toISOString();
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid --since value "${value}". Use e.g. 30d, 12h, 2w or an ISO date like 2026-11-01.`);
  }
  return d.toISOString();
}

/** "2026-11-27T05:15:12.779Z" → "2026-11-27". */
export function day(iso: string | undefined): string {
  return iso ? iso.slice(0, 10) : '—';
}
