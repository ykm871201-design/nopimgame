import { useEffect, useState } from 'react';
import { rpc } from '../../lib/api';
import { serverNow } from '../../lib/firebase';
import { TIMING, type GamePub, type Presence } from '../../../shared/types';

/**
 * 서버에는 타이머가 없으므로(서버리스) 마감 시각이 지나면 모둠 기기 중 하나가 tick 을 요청한다.
 * - 현재 차례 학생은 마감 직후, 다른 학생은 1.5~2.5초 뒤, 교사 관제 화면은 4초 뒤(안전장치)
 * - 서버는 버전(v)이 같을 때만 반영하므로 여러 기기가 동시에 요청해도 한 번만 처리된다.
 */
export function useTickDriver(
  roomId: string,
  groupId: string,
  game: GamePub | null,
  myUid: string | null,
  role: 'student' | 'teacher',
  presence: Record<string, Presence> | null,
) {
  const [retry, setRetry] = useState(0);
  const turnUid = game?.turn?.uid ?? null;
  const tp = turnUid ? presence?.[turnUid] : undefined;
  const tpOnline = presence === null || !!tp?.online;
  const tpLastSeen = tp?.lastSeen ?? game?.startedAt ?? 0;

  useEffect(() => {
    if (!game || game.paused || game.phase === 'finished') return;
    if (role === 'student' && (!myUid || !game.players?.[myUid] || game.removed?.[myUid])) return;
    const jitter = Math.random() * 1000;
    let target: number | null = null;
    let offlineUid: string | null = null;
    if (game.phase === 'rps' && game.rps) {
      const mine = !!myUid && game.rps.players?.includes(myUid) && !game.rps.submitted?.[myUid];
      target = game.rps.deadline + (role === 'teacher' ? 4000 : mine ? 300 : 1200 + jitter);
    } else if (game.phase === 'playing' && game.turn) {
      const t = game.turn;
      if (t.deadline) target = t.deadline + (role === 'teacher' ? 4000 : t.uid === myUid ? 300 : 1500 + jitter);
      if (!tpOnline && t.uid !== myUid) {
        const off = Math.max(tpLastSeen + TIMING.offlineSkipMs + 500, game.lockUntil) + (role === 'teacher' ? 3000 : jitter);
        if (target == null || off < target) {
          target = off;
          offlineUid = t.uid;
        }
      }
    }
    if (target == null) return;
    const v = game.v;
    let alive = true;
    const timer = setTimeout(
      () => {
        rpc<{ stale?: boolean }>('tick', { roomId, groupId, v, offlineUid, instance: game.instance })
          .then((r) => {
            // 시계 차이 등으로 아직 처리되지 않았다면 잠시 뒤 다시 시도
            if (r.stale && alive) setTimeout(() => alive && setRetry((x) => x + 1), 2500);
          })
          .catch(() => alive && setTimeout(() => alive && setRetry((x) => x + 1), 3000));
      },
      Math.max(0, target - serverNow()),
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, groupId, game?.instance, game?.v, game?.paused, game?.phase, myUid, role, tpOnline, tpLastSeen, retry]);
}
