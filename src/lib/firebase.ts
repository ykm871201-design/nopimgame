import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth';
import { connectDatabaseEmulator, forceWebSockets, getDatabase, onValue, ref } from 'firebase/database';

const env = import.meta.env;

export const firebaseConfigured = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_DATABASE_URL);

export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY || 'missing',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: env.VITE_FIREBASE_DATABASE_URL || 'https://missing.firebaseio.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'missing',
  appId: env.VITE_FIREBASE_APP_ID,
});

// 기본: 브라우저를 껐다 켜도 같은 학생으로 복귀(로컬 저장).
// VITE_TAB_SESSIONS=true 이면 탭마다 다른 학생이 되어 한 PC에서 여러 학생을 시험해 볼 수 있다.
const tabSessions = env.VITE_TAB_SESSIONS === 'true';
export const auth = initializeAuth(app, {
  persistence: tabSessions ? [browserSessionPersistence] : [indexedDBLocalPersistence, browserLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
export const db = getDatabase(app);
export const useEmulators = env.VITE_USE_EMULATORS === 'true';

if (useEmulators) {
  // 로컬 에뮬레이터의 장기 폴링 iframe은 최신 브라우저에서 unload 경고를 발생시킨다.
  forceWebSockets();
  const host = window.location.hostname === 'localhost' ? '127.0.0.1' : window.location.hostname;
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectDatabaseEmulator(db, host, 9000);
}

// Firebase 서버 시각과 기기 시각의 차이 (제한 시간·카드 뒤집기 타이밍을 모든 기기에서 같게 맞춤)
let offset = 0;
onValue(ref(db, '.info/serverTimeOffset'), (s) => {
  offset = Number(s.val()) || 0;
});
export const serverNow = () => Date.now() + offset;
