import { describe, expect, it } from 'vitest';
import {
  createGame,
  flip,
  forceEnd,
  hydrate,
  judgeRps,
  pause,
  removePlayer,
  replaceUidDeep,
  resume,
  skipTurn,
  submitRps,
  tick,
  GameError,
} from '../shared/engine.js';
import { DEFAULT_SETTINGS, TIMING, type GameNode, type RoomSettings } from '../shared/types.js';
import { DEFAULT_WORDS } from '../shared/words.js';

// 결정적인 난수 (테스트 재현용)
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

const players = [
  { uid: 'uA', name: '가온', number: 1 },
  { uid: 'uB', name: '나래', number: 2 },
  { uid: 'uC', name: '다온', number: 3 },
];

function make(settings: Partial<RoomSettings> = {}, n = 6, ps = players): GameNode {
  return createGame({
    round: 1,
    groupName: '1모둠',
    players: ps,
    pairs: DEFAULT_WORDS.slice(0, n),
    settings: { ...DEFAULT_SETTINGS, ...settings },
    now: 1000,
    rng: seeded(7),
  });
}

/** Firebase에 저장했다가 읽은 것처럼 빈 값과 null 을 제거 */
function roundTrip(n: GameNode): GameNode {
  const strip = (v: unknown): unknown => {
    if (v === null || v === undefined) return undefined;
    if (Array.isArray(v)) {
      const a = v.map(strip);
      return a.length ? a : undefined;
    }
    if (typeof v === 'object') {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as object)) {
        const s = strip(x);
        if (s !== undefined) o[k] = s;
      }
      return Object.keys(o).length ? o : undefined;
    }
    return v;
  };
  return strip(n) as GameNode;
}

const slotOf = (n: GameNode, side: 'L' | 'R', pairId: string) => n.priv[side].indexOf(pairId);

function playing(settings: Partial<RoomSettings> = {}) {
  let g = make({ orderMode: 'random', ...settings });
  const start = g.pub.lockUntil;
  return { g: roundTrip(g), start };
}

describe('가위바위보 판정', () => {
  it('모두 같거나 세 가지가 다 나오면 비김', () => {
    expect(judgeRps(['a', 'b'], { a: 'rock', b: 'rock' }).outcome).toBe('draw');
    expect(judgeRps(['a', 'b', 'c'], { a: 'rock', b: 'paper', c: 'scissors' }).outcome).toBe('draw');
  });
  it('승자가 한 명이면 결정', () => {
    expect(judgeRps(['a', 'b', 'c'], { a: 'rock', b: 'scissors', c: 'scissors' })).toEqual({
      outcome: 'decided',
      winners: ['a'],
    });
  });
  it('승자가 여러 명이면 승자끼리 다시', () => {
    expect(judgeRps(['a', 'b', 'c', 'd'], { a: 'paper', b: 'paper', c: 'rock', d: 'rock' })).toEqual({
      outcome: 'narrow',
      winners: ['a', 'b'],
    });
  });
});

describe('가위바위보 진행', () => {
  it('제출 전에 한 명만 남으면 빈 선택으로 순서를 결정한다', () => {
    const g = removePlayer(make({}, 6, players.slice(0, 2)), 'uB', 2000, seeded());
    expect(g.pub.order).toEqual(['uA']);
    expect(g.pub.rps!.last!.choices).toStrictEqual({});
  });

  it('제출과 자동 선택의 허용 구간은 겹치지 않는다', () => {
    const g = make();
    const { openAt, deadline } = g.pub.rps!;
    const submit = (at: number) => submitRps(g, 'uA', 'paper', at, seeded());
    expect(() => submit(openAt - 1)).toThrow(GameError);
    expect(submit(deadline - 1).pub.rps!.submitted.uA).toBe(true);
    expect(() => tick(g, deadline - 1, seeded())).toThrow(GameError);
    expect(() => submit(deadline)).toThrow(GameError);
    expect(tick(g, deadline, seeded()).pub.rps!.last!.auto.uA).toBe(true);
  });
  it('동점 → 승자끼리 재대결 → 첫 순서 결정, 나머지는 무작위', () => {
    let g = roundTrip(make());
    expect(g.pub.phase).toBe('rps');
    const t = g.pub.rps!.openAt;
    g = roundTrip(submitRps(g, 'uA', 'paper', t, seeded()));
    // 결과 발표 전에는 다른 학생의 선택이 공개 영역에 없어야 함
    expect(JSON.stringify(g.pub)).not.toContain('paper');
    g = roundTrip(submitRps(g, 'uB', 'paper', t, seeded()));
    g = roundTrip(submitRps(g, 'uC', 'rock', t, seeded()));
    expect(g.pub.phase).toBe('rps');
    expect(g.pub.rps!.last!.outcome).toBe('narrow');
    expect(g.pub.rps!.players).toEqual(['uA', 'uB']);
    const t2 = g.pub.rps!.openAt;
    expect(() => submitRps(g, 'uC', 'rock', t2, seeded())).toThrow(GameError);
    g = roundTrip(submitRps(g, 'uA', 'rock', t2, seeded()));
    g = roundTrip(submitRps(g, 'uB', 'rock', t2, seeded()));
    expect(g.pub.rps!.last!.outcome).toBe('draw');
    const t3 = g.pub.rps!.openAt;
    g = roundTrip(submitRps(g, 'uA', 'scissors', t3, seeded()));
    g = roundTrip(submitRps(g, 'uB', 'paper', t3, seeded()));
    expect(g.pub.phase).toBe('playing');
    expect(g.pub.order[0]).toBe('uA');
    expect(new Set(g.pub.order)).toEqual(new Set(['uA', 'uB', 'uC']));
    expect(g.pub.turn!.uid).toBe('uA');
  });

  it('제한 시간 내에 내지 않으면 자동 선택', () => {
    let g = roundTrip(make());
    g = roundTrip(submitRps(g, 'uA', 'rock', g.pub.rps!.openAt, seeded()));
    expect(() => tick(g, g.pub.rps!.deadline - 2000, seeded())).toThrow(/아직/);
    g = roundTrip(tick(g, g.pub.rps!.deadline + 10, seeded(3)));
    const last = hydrate(g).pub.rps!.last!;
    expect(last.auto.uB).toBe(true);
    expect(last.auto.uA).toBeFalsy();
    expect(last.choices.uA).toBe('rock');
  });
});

describe('카드 기억 놀이', () => {
  it('같은 짝을 고르면 점수와 카드 획득, 다음 학생 차례', () => {
    const { g: g0, start } = playing();
    let g = g0;
    const first = g.pub.turn!.uid;
    const pid = g.priv.L[0];
    g = roundTrip(flip(g, first, 'L', 0, start));
    expect(g.pub.turn!.L!.word).toBe(g.priv.words[pid].plain);
    g = roundTrip(flip(g, first, 'R', slotOf(g, 'R', pid), start + 500));
    const h = hydrate(g);
    expect(h.pub.reveal!.ok).toBe(true);
    expect(h.pub.scores[first]).toBe(1);
    expect(Object.keys(h.pub.claimed!)).toHaveLength(2);
    expect(h.pub.turn!.uid).not.toBe(first);
  });

  it('다른 짝이면 다시 뒤집고 차례가 넘어감, 헷갈린 낱말 기록', () => {
    const { g: g0, start } = playing();
    let g = g0;
    const first = g.pub.turn!.uid;
    const pL = g.priv.L[0];
    const wrongR = g.priv.R.findIndex((x) => x !== pL);
    g = roundTrip(flip(g, first, 'L', 0, start));
    g = roundTrip(flip(g, first, 'R', wrongR, start + 100));
    const h = hydrate(g);
    expect(h.pub.reveal!.ok).toBe(false);
    expect(h.pub.reveal!.hideAt).toBe(start + 100 + TIMING.missShowMs);
    expect(h.pub.claimed).toEqual({});
    expect(h.pub.scores[first]).toBe(0);
    expect(h.priv.stats[first].missed[pL]).toBe(1);
    expect(h.pub.turn!.uid).not.toBe(first);
    // 카드가 다시 뒤집히는 동안에는 다음 학생도 고를 수 없음
    expect(() => flip(g, h.pub.turn!.uid, 'L', 1, start + 500)).toThrow(/뒤집히는/);
    // 다음 학생이 고르면 지난 공개 정보는 지워짐
    const g2 = flip(g, h.pub.turn!.uid, 'L', 1, h.pub.reveal!.hideAt);
    expect(g2.pub.reveal).toBeNull();
  });

  it('잘못된 선택은 모두 거부', () => {
    const { g, start } = playing();
    const first = g.pub.turn!.uid;
    const other = ['uA', 'uB', 'uC'].find((u) => u !== first)!;
    expect(() => flip(g, other, 'L', 0, start)).toThrow(/친구의 차례/);
    expect(() => flip(g, 'zz', 'L', 0, start)).toThrow(/참가자/);
    expect(() => flip(g, first, 'L', 99, start)).toThrow(/없는 카드/);
    expect(() => flip(g, first, 'L', 0, start - 1000)).toThrow(/뒤집히는/);
    const g1 = flip(g, first, 'L', 0, start);
    expect(() => flip(g1, first, 'L', 1, start)).toThrow(/이 줄에서는/);
    const p = pause(g1, start + 10);
    expect(() => flip(p, first, 'R', 0, start + 20)).toThrow(/멈췄/);
  });

  it('이미 획득한 카드는 다시 고를 수 없음', () => {
    const { g: g0, start } = playing({ bonusTurn: true });
    let g = g0;
    const u = g.pub.turn!.uid;
    const pid = g.priv.L[2];
    g = flip(g, u, 'L', 2, start);
    g = flip(g, u, 'R', slotOf(g, 'R', pid), start);
    // 한 번 더 규칙: 같은 학생 차례 유지
    expect(g.pub.turn!.uid).toBe(u);
    expect(() => flip(g, u, 'L', 2, g.pub.lockUntil)).toThrow(/이미 가져간/);
  });

  it('첫 카드만 고른 채 시간이 지나면 카드가 다시 뒤집히고 다음 차례', () => {
    const { g: g0, start } = playing({ timeLimitOn: true, turnSeconds: 10 });
    let g = flip(g0, g0.pub.turn!.uid, 'L', 0, start);
    const u = g.pub.turn!.uid;
    expect(() => tick(g, start + 5000, seeded())).toThrow(/아직/);
    g = tick(g, start + 10000, seeded());
    expect(g.pub.turn!.uid).not.toBe(u);
    expect(g.pub.turn!.L).toBeNull();
    expect(g.pub.event!.type).toBe('timeout');
  });

  it('일시 정지 동안 흐른 시간만큼 마감 시각이 늦춰짐', () => {
    const { g: g0, start } = playing({ timeLimitOn: true, turnSeconds: 20 });
    const deadline = g0.pub.turn!.deadline!;
    let g = pause(g0, start + 5000);
    expect(() => tick(g, deadline + 1, seeded())).toThrow(/멈췄/);
    g = resume(g, start + 65000);
    expect(g.pub.turn!.deadline).toBe(deadline + 60000);
  });

  it('모든 카드를 획득하면 종료, 동점은 공동 우승', () => {
    let { g, start } = playing({ timeLimitOn: false });
    let t = start;
    let guard = 0;
    while (g.pub.phase === 'playing' && guard++ < 100) {
      const u = g.pub.turn!.uid;
      const free = g.priv.L.map((p, i) => [p, i] as const).find(([, i]) => !g.pub.claimed?.[`L${i}`])!;
      t = Math.max(t, g.pub.lockUntil);
      g = roundTrip(flip(g, u, 'L', free[1], t));
      g = roundTrip(flip(g, u, 'R', slotOf(g, 'R', free[0]), t));
    }
    const h = hydrate(g);
    expect(h.pub.phase).toBe('finished');
    expect(h.pub.final!.endedBy).toBe('complete');
    // 6쌍을 3명이 번갈아 → 2:2:2 공동 우승
    expect(h.pub.final!.winners).toHaveLength(3);
    expect(h.pub.final!.ranking.every((r) => r.rank === 1)).toBe(true);
  });

  it('교사: 차례 건너뛰기, 학생 제외, 강제 종료', () => {
    const { g: g0, start } = playing();
    const u = g0.pub.turn!.uid;
    let g = skipTurn(g0, start);
    expect(g.pub.turn!.uid).not.toBe(u);
    const cur = g.pub.turn!.uid;
    g = removePlayer(g, cur, start + 10, seeded());
    expect(g.pub.turn!.uid).not.toBe(cur);
    expect(g.pub.removed![cur]).toBe(true);
    g = forceEnd(g, start + 20);
    expect(g.pub.phase).toBe('finished');
    expect(g.pub.final!.endedBy).toBe('forced');
  });

  it('재접속 승인 시 uid 교체', () => {
    const { g } = playing();
    const r = replaceUidDeep(g, 'uB', 'uNEW');
    expect(r.pub.players.uNEW).toBeTruthy();
    expect(r.pub.players.uB).toBeUndefined();
    expect(r.pub.order).toContain('uNEW');
  });

  it('미리 보기 설정 시 모든 카드 공개 후 첫 차례 시작', () => {
    const g = make({ orderMode: 'random', previewOn: true, previewSeconds: 5 });
    expect(g.pub.preview!.L).toHaveLength(6);
    expect(g.pub.previewUntil - g.pub.introUntil).toBe(5000);
    expect(g.pub.lockUntil).toBe(g.pub.previewUntil);
    expect(() => flip(g, g.pub.turn!.uid, 'L', 0, g.pub.introUntil + 100)).toThrow(/뒤집히는/);
  });
});
