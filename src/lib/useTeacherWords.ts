import { useMemo } from 'react';
import { DEFAULT_WORDS, type WordPair } from '../../shared/words';
import { useLive } from './hooks';

/** 선생님의 낱말 목록 (직접 만든 목록이 없으면 기본 낱말) */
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
