import { describe, expect, it } from 'vitest';
import { assignRandom, planGroups } from '../shared/grouping.js';
import { pickPairs } from '../shared/pick.js';
import { DEFAULT_SETTINGS } from '../shared/types.js';
import { DEFAULT_WORDS } from '../shared/words.js';

describe('모둠 편성', () => {
  it('19명, 모둠당 4명 → 5모둠 (4,4,4,4,3)', () => {
    const p = planGroups(19, 4, 0);
    expect(p.sizes).toEqual([4, 4, 4, 4, 3]);
  });
  it('30명, 모둠당 4명 → 8모둠 (4×6, 3×2)', () => {
    const p = planGroups(30, 4, 0);
    expect(p.count).toBe(8);
    expect(p.sizes.reduce((a, b) => a + b)).toBe(30);
    expect(Math.max(...p.sizes) - Math.min(...p.sizes)).toBeLessThanOrEqual(1);
  });
  it('모둠 수 직접 지정: 19명 6모둠 → 4,3,3,3,3,3', () => {
    expect(planGroups(19, 4, 6).sizes).toEqual([4, 3, 3, 3, 3, 3]);
  });
  it('모둠 수가 너무 적으면 6명 이하가 되도록 보정', () => {
    const p = planGroups(25, 4, 2);
    expect(p.count).toBe(5);
    expect(p.warning).toBeTruthy();
  });
  it('모든 학생이 정확히 한 번씩 배정', () => {
    const uids = Array.from({ length: 23 }, (_, i) => `u${i}`);
    const g = assignRandom(uids, planGroups(23, 5, 0));
    expect(g.flat().sort()).toEqual(uids.slice().sort());
  });
});

describe('낱말 고르기', () => {
  it('난이도별 쌍 수', () => {
    for (const [d, n] of [['easy', 6], ['normal', 10], ['hard', 12], ['challenge', 16]] as const) {
      expect(pickPairs(DEFAULT_WORDS, { ...DEFAULT_SETTINGS, difficulty: d }, Math.random).pairs).toHaveLength(n);
    }
  });
  it('쉬움은 기본 낱말 위주', () => {
    const r = pickPairs(DEFAULT_WORDS, { ...DEFAULT_SETTINGS, difficulty: 'easy' }, Math.random);
    expect(r.pairs.every((w) => w.difficulty === 1)).toBe(true);
  });
  it('교사가 고른 낱말만 사용, 글자가 겹치는 짝은 제외', () => {
    const words = [...DEFAULT_WORDS, { id: 'x1', plain: '밥', honorific: '진지', example: '', difficulty: 1 as const }];
    const r = pickPairs(words, { ...DEFAULT_SETTINGS, difficulty: 'challenge', wordIds: ['w01', 'x1', 'w02'] }, Math.random);
    expect(r.pairs).toHaveLength(2);
  });
});
