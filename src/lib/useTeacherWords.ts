import { useMemo } from 'react';
import { DEFAULT_BASE_WORDS, parseBaseWords, type BaseWord } from '../../shared/baseWords';
import type { GameType } from '../../shared/types';
import { DEFAULT_WORDS, type WordPair } from '../../shared/words';
import { useLive } from './hooks';

/** 선생님의 높임말 낱말 목록 (직접 만든 목록이 없으면 기본 낱말) */
export function useTeacherWords(uid: string | null) {
  const live = useLive<Record<string, Omit<WordPair, 'id'>>>(uid ? `wordSets/${uid}/main/words` : null);
  const words = useMemo<WordPair[]>(() => {
    if (!live.data) return DEFAULT_WORDS;
    return Object.entries(live.data)
      .map(([id, w]) => ({ id, plain: w.plain, honorific: w.honorific, example: w.example || '', difficulty: (w.difficulty || 2) as 1 | 2 | 3 }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }, [live.data]);
  return { words, custom: !!live.data, loading: live.loading };
}

/** 선생님의 기본형 놀이 낱말 목록 (직접 만든 목록이 없으면 기본 낱말) */
export function useTeacherBaseWords(uid: string | null) {
  const live = useLive<Parameters<typeof parseBaseWords>[0]>(uid ? `wordSets/${uid}/base/words` : null);
  const words = useMemo<BaseWord[]>(() => parseBaseWords(live.data) ?? DEFAULT_BASE_WORDS, [live.data]);
  return { words, custom: !!live.data, loading: live.loading };
}

export interface WordChoice {
  id: string;
  from: string; // 카드에 나오는 낱말
  to: string; // 짝(높임말) 또는 기본형
  difficulty: 1 | 2 | 3;
}

/** 방 설정에서 고를 낱말 목록: 그 방의 놀이 종류에 맞는 선생님 낱말 */
export function useWordChoices(uid: string, gameType: GameType) {
  const base = gameType === 'base';
  const honorific = useTeacherWords(base ? null : uid);
  const baseWords = useTeacherBaseWords(base ? uid : null);
  const words = useMemo<WordChoice[]>(
    () =>
      base
        ? baseWords.words.map((w) => ({ id: w.id, from: w.forms.join(' · '), to: w.base, difficulty: w.difficulty }))
        : honorific.words.map((w) => ({ id: w.id, from: w.plain, to: w.honorific, difficulty: w.difficulty })),
    [base, honorific.words, baseWords.words],
  );
  return { words, loading: base ? baseWords.loading : honorific.loading };
}
