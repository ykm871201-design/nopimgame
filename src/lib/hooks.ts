import { useEffect, useMemo, useRef, useState } from 'react';
import { hydratePub } from '../../shared/engine';
import type { GamePub } from '../../shared/types';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { onValue, ref } from 'firebase/database';
import { auth, db, serverNow } from './firebase';

export function useAuthUser() {
  const [state, setState] = useState<{ user: User | null; loading: boolean }>({
    user: auth.currentUser,
    loading: !auth.currentUser,
  });
  useEffect(() => onAuthStateChanged(auth, (user) => setState({ user, loading: false })), []);
  return state;
}

export interface Live<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
}

/** Realtime Database 경로 하나를 실시간 구독 */
export function useLive<T>(path: string | null): Live<T> {
  const [state, setState] = useState<Live<T>>({ data: null, loading: !!path, error: null });
  useEffect(() => {
    if (!path) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    return onValue(
      ref(db, path),
      (snap) => setState({ data: snap.val() as T, loading: false, error: null }),
      (error) => setState({ data: null, loading: false, error }),
    );
  }, [path]);
  return state;
}

/** 서버 기준 현재 시각 (interval ms 마다 갱신) */
export function useServerNow(interval = 250) {
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), interval);
    return () => clearInterval(t);
  }, [interval]);
  return now;
}

export function usePrevious<T>(value: T) {
  const r = useRef<T | undefined>(undefined);
  useEffect(() => {
    r.current = value;
  });
  return r.current;
}

/** 연결 상태 (.info/connected). 잠깐 끊긴 것은 1.5초 유예 */
export function useConnected() {
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = onValue(ref(db, '.info/connected'), (s) => {
      clearTimeout(timer);
      if (s.val()) setConnected(true);
      else timer = setTimeout(() => setConnected(false), 1500);
    });
    return () => {
      clearTimeout(timer);
      unsub();
    };
  }, []);
  return connected;
}

/** 모둠 게임의 공개 상태 구독 (빈 값 보정 포함) */
export function useGame(roomId: string, groupId: string | null): Live<GamePub> {
  const live = useLive<GamePub>(groupId ? `games/${roomId}/${groupId}/pub` : null);
  const data = useMemo(() => (live.data ? hydratePub(live.data) : null), [live.data]);
  return { ...live, data };
}
