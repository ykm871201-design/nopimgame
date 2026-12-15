import { DIFFICULTIES, type RoomSettings } from './types.js';
import type { WordPair } from './words.js';

/**
 * 난이도와 교사가 고른 낱말 목록에 맞춰 이번 판에 쓸 낱말 짝을 고른다.
 * - 난이도에 맞는 낱말(difficulty <= maxWordLevel)을 먼저, 그다음 나머지를 무작위로 채운다.
 * - 본래의 낱말이나 높임 낱말 글자가 겹치는 짝은 하나만 사용한다(카드만 보고 혼동되지 않도록).
 */
export function pickPairs(all: WordPair[], settings: RoomSettings, rng: () => number) {
  const diff = DIFFICULTIES.find((d) => d.id === settings.difficulty) ?? DIFFICULTIES[1];
  const allowed = settings.wordIds && settings.wordIds.length ? new Set(settings.wordIds) : null;
  const pool = all.filter((w) => w.plain?.trim() && w.honorific?.trim() && (!allowed || allowed.has(w.id)));
  const keyed = pool.map((w) => ({ w, k: (w.difficulty <= diff.maxWordLevel ? 0 : 1) + rng() * 0.9 }));
  keyed.sort((a, b) => a.k - b.k);
  const used = new Set<string>();
  const out: WordPair[] = [];
  for (const { w } of keyed) {
    if (out.length >= diff.pairs) break;
    const a = 'p:' + w.plain.trim();
    const b = 'h:' + w.honorific.trim();
    if (used.has(a) || used.has(b)) continue;
    used.add(a);
    used.add(b);
    out.push({ ...w, plain: w.plain.trim(), honorific: w.honorific.trim() });
  }
  return { pairs: out, wanted: diff.pairs };
}
