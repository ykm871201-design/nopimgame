import { isRegular, stemOf, type BaseWord } from './baseWords.js';
import { DIFFICULTIES, type RoomSettings } from './types.js';
import type { WordPair } from './words.js';

const levelOf = (settings: RoomSettings) => DIFFICULTIES.find((d) => d.id === settings.difficulty) ?? DIFFICULTIES[1];

/** 교사가 고른 낱말만 남기고, 난이도에 맞는 낱말(difficulty <= maxWordLevel)을 앞에 두어 섞는다. */
function candidates<T extends { id: string; difficulty: number }>(all: T[], settings: RoomSettings, rng: () => number): T[] {
  const max = levelOf(settings).maxWordLevel;
  const allowed = settings.wordIds?.length ? new Set(settings.wordIds) : null;
  return all
    .filter((w) => !allowed || allowed.has(w.id))
    .map((w) => ({ w, k: (w.difficulty <= max ? 0 : 1) + rng() * 0.9 }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.w);
}

/**
 * 난이도와 교사가 고른 낱말 목록에 맞춰 이번 판에 쓸 낱말 짝을 고른다.
 * - 난이도에 맞는 낱말(difficulty <= maxWordLevel)을 먼저, 그다음 나머지를 무작위로 채운다.
 * - 본래의 낱말이나 높임 낱말 글자가 겹치는 짝은 하나만 사용한다(카드만 보고 혼동되지 않도록).
 */
export function pickPairs(all: WordPair[], settings: RoomSettings, rng: () => number) {
  const wanted = levelOf(settings).pairs;
  const used = new Set<string>();
  const out: WordPair[] = [];
  for (const w of candidates(all.filter((x) => x.plain?.trim() && x.honorific?.trim()), settings, rng)) {
    if (out.length >= wanted) break;
    const a = 'p:' + w.plain.trim();
    const b = 'h:' + w.honorific.trim();
    if (used.has(a) || used.has(b)) continue;
    used.add(a);
    used.add(b);
    out.push({ ...w, plain: w.plain.trim(), honorific: w.honorific.trim() });
  }
  return { pairs: out, wanted };
}

/**
 * 활용형 가운데 카드로 쓸 두 개를 고른다.
 * 모양이 바뀌는 낱말(걷다 → 걸어서)은 바뀌지 않은 꼴(걷고)과 바뀐 꼴(걸어서)을 하나씩 골라 기본형을 알아낼 수 있게 한다.
 */
export function pickForms(w: Pick<BaseWord, 'base' | 'forms'>, rng: () => number): [string, string] {
  const any = (list: string[]) => list[Math.floor(rng() * list.length)];
  const kept = w.forms.filter((f) => f.startsWith(stemOf(w.base)));
  const first = any(kept.length ? kept : w.forms);
  const changed = w.forms.filter((f) => !kept.includes(f));
  const rest = !isRegular(w.base, w.forms) && kept.length ? changed : w.forms.filter((f) => f !== first);
  return [first, any(rest)];
}

/** 기본형 놀이에 쓸 낱말 짝. 기본형이나 카드 글자가 겹치는 낱말은 한 판에 함께 쓰지 않는다. (예: 듣다·들다의 '들어서') */
export function pickBasePairs(all: BaseWord[], settings: RoomSettings, rng: () => number) {
  const wanted = levelOf(settings).pairs;
  const used = new Set<string>();
  const out: WordPair[] = [];
  for (const w of candidates(all, settings, rng)) {
    if (out.length >= wanted) break;
    const texts = [w.base, ...w.forms];
    if (texts.some((t) => used.has(t))) continue;
    texts.forEach((t) => used.add(t));
    const [plain, honorific] = pickForms(w, rng);
    out.push({ id: w.id, plain, honorific, base: w.base, example: w.example, difficulty: w.difficulty });
  }
  return { pairs: out, wanted };
}
