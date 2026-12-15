import { onDisconnect, onValue, ref, serverTimestamp, set } from 'firebase/database';
import { db } from './firebase';

/** 학생 접속 상태 기록. 연결이 끊기면 Firebase 서버가 자동으로 online=false 를 기록한다. */
export function startPresence(roomId: string, uid: string) {
  const pRef = ref(db, `presence/${roomId}/${uid}`);
  const unsub = onValue(ref(db, '.info/connected'), async (snap) => {
    if (!snap.val()) return;
    try {
      await onDisconnect(pRef).set({ online: false, lastSeen: serverTimestamp() });
      await set(pRef, { online: true, lastSeen: serverTimestamp() });
    } catch {
      /* 방에서 내보내진 경우 등: 무시 */
    }
  });
  const onHide = () => {
    if (document.visibilityState === 'visible') set(pRef, { online: true, lastSeen: serverTimestamp() }).catch(() => {});
  };
  document.addEventListener('visibilitychange', onHide);
  return () => {
    unsub();
    document.removeEventListener('visibilitychange', onHide);
    onDisconnect(pRef).cancel().catch(() => {});
    set(pRef, { online: false, lastSeen: serverTimestamp() }).catch(() => {});
  };
}
