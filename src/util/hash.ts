import { createHash } from 'node:crypto';

/** Short, stable content hash. Used to compare edits without storing their text. */
export function shortHash(text: string): string {
  if (text === '') return '';
  return createHash('sha1').update(text).digest('hex').slice(0, 12);
}
