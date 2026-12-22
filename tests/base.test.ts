import { describe, expect, it } from 'vitest';
import { DEFAULT_BASE_WORDS, baseOptions, isRegular, parseBaseWords, stemOf, type BaseWord } from '../shared/baseWords.js';
import { answerBase, createGame, flip, forceEnd, foundPairs, hydrate, pause, resume, skipTurn, tick } from '../shared/engine.js';
import { pickBasePairs, pickForms } from '../shared/pick.js';
import { DEFAULT_SETTINGS, DIFFICULTIES, TIMING, type GameNode, type RoomSettings } from '../shared/types.js';

function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

/** Firebase에 저장했다가 읽은 것처럼 빈 값을 없앤다. undefined가 있으면 실제 저장이 실패하므로 오류로 본다. */
function roundTrip(n: GameNode): GameNode {
  const strip = (v: unknown): unknown => {
    if (v === undefined) throw new Error('undefined는 Firebase에 저장할 수 없음');
    if (v === null || typeof v !== 'object') return v ?? undefined;
    const entries = Object.entries(v).map(([k, x]) => [k, strip(x)] as const).filter(([, x]) => x !== undefined);
    if (!entries.length) return undefined;
    return Array.isArray(v) ? entries.map(([, x]) => x) : Object.fromEntries(entries);
  };
  return strip(n) as GameNode;
}

const players = [
  { uid: 'uA', name: '가온', number: 1 },
  { uid: 'uB', name: '나래', number: 2 },
];

function start(settings: Partial<RoomSettings> = {}, seed = 7) {
  const s: RoomSettings = { ...DEFAULT_SETTINGS, orderMode: 'random', difficulty: 'easy', ...settings };
  const rng = seeded(seed);
  const g = createGame({
    gameType: 'base',
    round: 1,
    groupName: '1모둠',
    players,
    pairs: pickBasePairs(DEFAULT_BASE_WORDS, s, rng).pairs,
    settings: s,
    now: 1000,
    rng,
  });
  return { g: roundTrip(g), t: g.pub.lockUntil, me: g.pub.turn!.uid };
}

const mateOf = (g: GameNode, slot: number) => g.priv.L.findIndex((id, i) => i !== slot && id === g.priv.L[slot]);
const strangerOf = (g: GameNode, slot: number) => g.priv.L.findIndex((id) => id !== g.priv.L[slot]);
const baseAt = (g: GameNode, slot: number) => g.priv.words[g.priv.L[slot]].base!;

/** 첫 카드와 그 짝을 뒤집어 기본형을 고르는 단계까지 */
function toAsk(settings: Partial<RoomSettings> = {}) {
  const { g: g0, t, me } = start(settings);
  let g = roundTrip(flip(g0, me, 'L', 0, t));
  g = roundTrip(flip(g, me, 'L', mateOf(g, 0), t + 500));
  return { g, t: t + 500, me, base: baseAt(g, 0) };
}

describe('기본형 낱말 데이터', () => {
  it('난이도마다 낱말이 넉넉하고, 쉬움·보통에는 교과서 방법이 통하는 낱말만 있다', () => {
    const level = (n: number) => DEFAULT_BASE_WORDS.filter((w) => w.difficulty === n);
    expect(DEFAULT_BASE_WORDS).toHaveLength(80);
    expect(level(1).length).toBeGreaterThanOrEqual(6 * 3); // 쉬움(6쌍)을 세 판 해도 겹치지 않을 만큼
    expect([...level(1), ...level(2)].filter((w) => !isRegular(w.base, w.forms))).toEqual([]);
    expect(level(3).filter((w) => isRegular(w.base, w.forms))).toEqual([]);
  });

  it('카드에 적힌 글자만 보고 기본형을 하나로 정할 수 있다 (같은 활용형이 두 낱말에 없음)', () => {
    const all = DEFAULT_BASE_WORDS.flatMap((w) => [w.base, ...w.forms]);
    expect(all.filter((x, i) => all.indexOf(x) !== i)).toEqual([]);
    expect(new Set(DEFAULT_BASE_WORDS.map((w) => w.id)).size).toBe(DEFAULT_BASE_WORDS.length);
  });

  it('활용형 표기가 받침과 모음에 맞고, 예문에 활용형이 나온다', () => {
    const wrong: string[] = [];
    for (const w of DEFAULT_BASE_WORDS) {
      const stem = stemOf(w.base);
      const code = stem.charCodeAt(stem.length - 1) - 0xac00;
      const vowel = Math.floor(code / 28) % 21;
      const eu = code % 28 ? '으' : '';
      const seo = code % 28 ? `${stem}${[0, 2, 8].includes(vowel) ? '아' : '어'}서` : null; // ㅏ, ㅑ, ㅗ 뒤에는 '아서'
      if (w.forms[0] !== `${stem}고` || w.forms.length < 3) wrong.push(`${w.base}: ${w.forms}`);
      if (w.difficulty < 3) {
        for (const f of w.forms) {
          const good = [`${stem}고`, `${stem}${eu}니`, `${stem}${eu}면`].includes(f) || (seo ? f === seo : f.startsWith(stem) && f.endsWith('서'));
          if (!good) wrong.push(`${w.base} → ${f}`);
        }
      }
      if (!w.forms.some((f) => w.example.includes(f)) || w.example.length > 80) wrong.push(`예문: ${w.example}`);
    }
    expect(wrong).toEqual([]);
  });

  it('선생님 낱말을 읽을 때 카드 두 장을 만들 수 없는 낱말은 뺀다', () => {
    expect(parseBaseWords(null)).toBeNull();
    const parsed = parseBaseWords({ a: { base: '묶다', forms: ['묶고', '묶고', '묶어서'] }, b: { base: '풀다', forms: ['풀고'] }, c: {} })!;
    expect(parsed).toEqual([{ id: 'a', base: '묶다', forms: ['묶고', '묶어서'], example: '', difficulty: 2 }]);
  });
});

describe('기본형 낱말 고르기', () => {
  it('난이도에 맞는 쌍 수를 채우고 카드 글자가 겹치지 않는다', () => {
    for (const d of DIFFICULTIES) {
      for (let seed = 1; seed <= 40; seed++) {
        const { pairs } = pickBasePairs(DEFAULT_BASE_WORDS, { ...DEFAULT_SETTINGS, difficulty: d.id }, seeded(seed));
        expect(pairs).toHaveLength(d.pairs);
        expect(new Set(pairs.flatMap((p) => [p.plain, p.honorific])).size).toBe(d.pairs * 2);
        expect(Math.max(...pairs.map((p) => p.difficulty))).toBeLessThanOrEqual(d.maxWordLevel);
      }
    }
  });

  it('모양이 바뀌는 낱말은 바뀌지 않은 꼴과 바뀐 꼴을 하나씩 쓴다', () => {
    const walk = DEFAULT_BASE_WORDS.find((w) => w.base === '걷다')!;
    const block = DEFAULT_BASE_WORDS.find((w) => w.base === '막다')!;
    const rng = seeded(3);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const [a, b] = pickForms(walk, rng);
      expect(a).toBe('걷고');
      expect(b.startsWith('걸')).toBe(true);
      const two = pickForms(block, rng);
      expect(new Set(two).size).toBe(2);
      seen.add(two.join());
    }
    expect(seen.size).toBeGreaterThan(6); // 판마다 다른 활용형이 나온다
  });

  it("선생님이 '듣다'와 '들다'를 모두 넣어도 '들어서'가 겹쳐 한 판에 함께 나오지 않는다", () => {
    const words: BaseWord[] = [
      { id: 'a', base: '듣다', forms: ['듣고', '들어서'], example: '', difficulty: 1 },
      { id: 'b', base: '들다', forms: ['들고', '들어서'], example: '', difficulty: 1 },
      { id: 'c', base: '막다', forms: ['막고', '막아서'], example: '', difficulty: 1 },
    ];
    expect(pickBasePairs(words, DEFAULT_SETTINGS, seeded()).pairs).toHaveLength(2);
  });

  it('기본형 보기는 정답 하나를 포함한 서로 다른 4개다', () => {
    const pool = DEFAULT_BASE_WORDS.map((w) => w.base);
    const rng = seeded(5);
    const places = new Set<number>();
    for (const w of DEFAULT_BASE_WORDS) {
      const forms = pickForms(w, rng);
      const options = baseOptions(w.base, forms, pool, rng);
      expect(new Set(options).size).toBe(4);
      expect(options).toContain(w.base);
      expect(options.some((o) => forms.includes(o))).toBe(false);
      places.add(options.indexOf(w.base));
    }
    expect(places.size).toBe(4); // 정답 자리가 고정되지 않음
    expect(baseOptions('막다', ['막고', '막으니'], pool, rng)).toEqual(expect.arrayContaining(['막다', '막으다', '막고다']));
  });
});

describe('기본형 메모리 게임', () => {
  it('카드를 한 더미로 섞고, 정답은 공개 상태에 넣지 않는다', () => {
    const { g } = start();
    expect(g.priv.L).toHaveLength(12);
    expect(g.priv.faces).toHaveLength(12);
    const open = JSON.stringify(g.pub);
    for (const w of Object.values(g.priv.words)) for (const text of [w.plain, w.honorific, w.base!]) expect(open).not.toContain(`"${text}"`);
  });

  it('기본형이 같은 두 장을 찾고 기본형을 맞히면 두 장을 가져간다', () => {
    const { g, t, me, base } = toAsk();
    const ask = g.pub.turn!.ask!;
    expect(g.pub.turn!.uid).toBe(me);
    expect(ask.options).toContain(base);
    expect(ask.changed).toBe(false);
    expect(hydrate(g).pub.scores[me]).toBe(0); // 아직 가져가지 않음
    const h = hydrate(roundTrip(answerBase(g, me, base, t + 2000)));
    expect(h.pub.reveal).toMatchObject({ ok: true, choice: base });
    expect(h.pub.scores[me]).toBe(1);
    expect(Object.keys(h.pub.claimed!)).toHaveLength(2);
    expect(foundPairs(h.pub)).toEqual({ [me]: [g.priv.L[0]] });
    expect(h.priv.stats[me]).toMatchObject({ tries: 1, correct: 1 });
    expect(h.pub.turn!.uid).not.toBe(me);
    expect(h.pub.turn!.ask).toBeNull();
  });

  it('모양이 바뀌는 낱말이면 다른 힌트를 보여 주도록 알린다', () => {
    const g = createGame({
      gameType: 'base', round: 1, groupName: '1모둠', players, now: 0, rng: seeded(),
      pairs: [{ id: 'a', plain: '걷고', honorific: '걸어서', base: '걷다' }, { id: 'b', plain: '막고', honorific: '막으니', base: '막다' }],
      settings: { ...DEFAULT_SETTINGS, orderMode: 'random' },
    });
    const slot = g.priv.L.indexOf('a');
    const { t, uid } = { t: g.pub.lockUntil, uid: g.pub.turn!.uid };
    const asked = flip(flip(g, uid, 'L', slot, t), uid, 'L', mateOf(g, slot), t);
    expect(asked.pub.turn!.ask!.changed).toBe(true);
  });

  it('짝은 찾았지만 기본형이 틀리면 카드를 다시 덮고 다음 차례', () => {
    const { g, t, me, base } = toAsk();
    const wrong = g.pub.turn!.ask!.options.find((o) => o !== base)!;
    const h = hydrate(roundTrip(answerBase(g, me, wrong, t + 2000)));
    expect(h.pub.reveal).toMatchObject({ ok: false, choice: wrong });
    expect(h.pub.claimed).toEqual({});
    expect(h.priv.stats[me].missed).toEqual({ [g.priv.L[0]]: 1 });
    expect(h.pub.turn!.uid).not.toBe(me);
    // 다음 친구가 같은 짝을 찾아 가져갈 수 있다.
    const next = h.pub.turn!.uid;
    let k = flip(h, next, 'L', 0, h.pub.lockUntil);
    k = flip(k, next, 'L', mateOf(k, 0), h.pub.lockUntil);
    expect(answerBase(k, next, base, h.pub.lockUntil).pub.scores[next]).toBe(1);
  });

  it('기본형이 다른 두 장이면 묻지 않고 다시 덮는다', () => {
    const { g: g0, t, me } = start();
    const g1 = flip(g0, me, 'L', 0, t);
    const h = hydrate(roundTrip(flip(g1, me, 'L', strangerOf(g1, 0), t)));
    expect(h.pub.reveal!.ok).toBe(false);
    expect(h.pub.reveal!.choice).toBeUndefined();
    expect(h.pub.turn!.uid).not.toBe(me);
    expect(Object.keys(h.priv.stats[me].missed)).toHaveLength(2);
  });

  it('잘못된 선택은 모두 거부', () => {
    const { g: g0, t: t0, me: first } = start();
    const g1 = flip(g0, first, 'L', 0, t0);
    expect(() => flip(g1, first, 'L', 0, t0)).toThrow(/방금 뒤집은/);
    expect(() => flip(g1, first, 'R', 0, t0)).toThrow(/없는 카드/);
    expect(() => flip(g1, first, 'L', 12, t0)).toThrow(/없는 카드/);
    expect(() => answerBase(g1, first, '막다', t0)).toThrow(/고르는 시간이 아니/);

    const { g, t, me, base } = toAsk();
    const other = players.find((p) => p.uid !== me)!.uid;
    expect(() => answerBase(g, other, base, t)).toThrow(/친구의 차례/);
    expect(() => answerBase(g, me, '없는말', t)).toThrow(/보기에 있는/);
    expect(() => flip(g, me, 'L', strangerOf(g, 0), t)).toThrow(/기본형을 먼저/);
    expect(() => answerBase(pause(g, t), me, base, t)).toThrow(/멈췄/);
  });

  it('차례가 끝나기 직전에 짝을 찾아도 기본형을 고를 시간을 준다', () => {
    const { g: g0, t, me } = start({ turnSeconds: 10 });
    let g = flip(g0, me, 'L', 0, t);
    g = flip(g, me, 'L', mateOf(g, 0), t + 9500);
    const end = t + 9500 + TIMING.askDelayMs + TIMING.askMinMs;
    expect(g.pub.turn!.deadline).toBe(end);
    expect(() => tick(g, end - 1000, seeded())).toThrow(/아직/);
    const h = hydrate(roundTrip(tick(g, end, seeded())));
    expect(h.pub.event!.type).toBe('timeout');
    expect(h.pub.turn).toMatchObject({ ask: null, L: null, R: null });
    expect(h.pub.turn!.uid).not.toBe(me);
    expect(h.priv.stats[me]).toMatchObject({ tries: 1, correct: 0, missed: { [g.priv.L[0]]: 1 } });
    // 남은 시간이 넉넉하면 원래 마감을 그대로 둔다.
    expect(toAsk({ turnSeconds: 60 }).g.pub.turn!.deadline).toBe(start({ turnSeconds: 60 }).g.pub.turn!.deadline);
  });

  it('기본형을 고르는 중에 멈췄다 다시 시작하거나 차례를 건너뛸 수 있다', () => {
    const { g, t, me, base } = toAsk();
    const back = resume(pause(g, t + 100), t + 60100);
    expect(back.pub.turn!.ask!.openAt).toBe(g.pub.turn!.ask!.openAt + 60000);
    expect(back.pub.turn!.deadline).toBe(g.pub.turn!.deadline! + 60000);
    expect(answerBase(back, me, base, t + 61000).pub.scores[me]).toBe(1);
    expect(skipTurn(g, t).pub.turn!.ask).toBeFalsy();
    expect(forceEnd(g, t).pub.phase).toBe('finished');
  });

  it('미리 보기는 한 더미의 모든 카드를 보여 준다', () => {
    const { g } = start({ previewOn: true });
    expect(hydrate(g).pub.preview).toEqual({ L: g.priv.faces, R: [] });
  });

  it('도전 난이도까지 끝까지 진행하면 점수 합이 쌍 수와 같다', () => {
    for (const { id, pairs } of DIFFICULTIES) {
      let { g, t } = start({ difficulty: id, timeLimitOn: false });
      for (let guard = 0; g.pub.phase === 'playing' && guard < 50; guard++) {
        const uid = g.pub.turn!.uid;
        const slot = g.priv.L.findIndex((_, i) => !g.pub.claimed?.[`L${i}`]);
        t = Math.max(t, g.pub.lockUntil);
        g = roundTrip(flip(g, uid, 'L', slot, t));
        g = roundTrip(flip(g, uid, 'L', mateOf(g, slot), t));
        g = roundTrip(answerBase(g, uid, baseAt(g, slot), t));
      }
      const { pub } = hydrate(g);
      expect(pub.phase).toBe('finished');
      expect(pub.final!.endedBy).toBe('complete');
      expect(Object.values(pub.scores).reduce((a, b) => a + b)).toBe(pairs);
      expect(Object.values(foundPairs(pub)).flat().sort()).toEqual(Object.keys(g.priv.words).sort());
    }
  });
});
