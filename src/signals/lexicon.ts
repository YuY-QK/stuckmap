/**
 * Phrases that mark the next human message as a correction or an abandonment
 * (docs/design.md §2.4). Only the start of the message is checked, so a long
 * prompt that happens to contain "wrong" somewhere doesn't count.
 */
export const HEAD_CHARS = 80;

const CORRECTION_ZH = [
  '不对',
  '错了',
  '不是这样',
  '不是这个',
  '不是我要',
  '撤回',
  '撤销',
  '回滚',
  '改回去',
  '改回来',
  '别改',
  '不要改',
  '又错',
  '还是不行',
  '还是报错',
  '还是错',
  '没用',
  '搞错',
  '重来',
  '不行',
];

const CORRECTION_EN: RegExp[] = [
  /^(no|nope|nah)\b/,
  /^stop\b/,
  /\bwrong\b/,
  /\brevert\b/,
  /\bundo\b/,
  /\bthat'?s not\b/,
  /\bthat is not\b/,
  /\bnot what i\b/,
  /\bstill (failing|fails|broken|not working|doesn'?t work|wrong)\b/,
  /\b(doesn'?t|does not|didn'?t|did not) work\b/,
  /\byou broke\b/,
  /\bbroke (it|the|this)\b/,
  /\bput it back\b/,
  /\bdon'?t (change|touch|modify)\b/,
];

const ABANDON_ZH = ['算了', '换个思路', '换个方法', '换种方法', '换个方案', '先不管', '先不弄', '先不改', '放弃', '不用了', '不做了'];

const ABANDON_EN: RegExp[] = [
  /\bforget (it|that|about it)\b/,
  /\bnever ?mind\b/,
  /\b(let'?s )?try (something else|a different|another) (approach|way)?/,
  /\bdifferent approach\b/,
  /\bstart over\b/,
  /\bscrap (it|that|this)\b/,
  /\bgive up\b/,
];

function match(text: string, zh: string[], en: RegExp[], extra: string[]): string | null {
  const head = text.trim().slice(0, HEAD_CHARS).toLowerCase();
  if (!head) return null;
  for (const term of zh) if (head.includes(term)) return term;
  for (const re of en) {
    const m = re.exec(head);
    if (m) return m[0].trim();
  }
  for (const term of extra) if (term && head.includes(term.toLowerCase())) return term;
  return null;
}

export function matchCorrection(text: string, extra: string[] = []): string | null {
  return match(text, CORRECTION_ZH, CORRECTION_EN, extra);
}

export function matchAbandon(text: string, extra: string[] = []): string | null {
  return match(text, ABANDON_ZH, ABANDON_EN, extra);
}
