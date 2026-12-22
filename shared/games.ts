// 놀이 종류마다 다른 이름과 안내 문구
import type { GameType, RoomWord } from './types.js';

interface GameInfo {
  id: GameType;
  label: string; // 고르기 단추와 표
  title: string; // 앱 이름
  unit: string; // 단원
  summary: string;
  foundLabel: string;
}

export const GAMES: Record<GameType, GameInfo> = {
  honorific: {
    id: 'honorific',
    label: '높임말',
    title: '높임말 기억 탐험대',
    unit: '국어 3-2 나 · 4단원 서로 존중하며 대화해요',
    summary: '본래의 낱말과 높임의 뜻이 있는 낱말의 짝을 찾아요. 예) 밥, 진지',
    foundLabel: '내가 찾은 높임 표현',
  },
  base: {
    id: 'base',
    label: '낱말의 기본형',
    title: '기본형 기억 탐험대',
    unit: '국어 3-2 나 · 5단원 사전으로 여는 세상',
    summary: '기본형이 같은 낱말 두 장을 찾고 기본형을 맞혀요. 예) 막고, 막으니는 막다',
    foundLabel: '내가 찾은 낱말의 기본형',
  },
};

export const GAME_LIST = Object.values(GAMES);

/** 놀이 종류가 저장되지 않은 예전 방은 높임말 놀이다. */
export const gameTypeOf = (v: unknown): GameType => (v === 'base' ? 'base' : 'honorific');

/** 낱말 짝을 한 줄로: '밥 → 진지' / '막고 · 막으니 → 막다' */
export const pairText = (w: Pick<RoomWord, 'plain' | 'honorific' | 'base'>) =>
  w.base ? `${w.plain} · ${w.honorific} → ${w.base}` : `${w.plain} → ${w.honorific}`;
