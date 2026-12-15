// Firebase Admin SDK 초기화 (서버 전용, 클라이언트 번들에 절대 포함되지 않음)
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';

let app: App | undefined;

function readServiceAccount(): Record<string, string> | null {
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (b64) return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  if (raw) return JSON.parse(raw);
  if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return {
      project_id: process.env.FIREBASE_PROJECT_ID || '',
      client_email: process.env.FIREBASE_CLIENT_EMAIL,
      private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    };
  }
  return null;
}

export function adminApp(): App {
  if (app) return app;
  if (getApps().length) return (app = getApps()[0]);
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!databaseURL) throw new Error('FIREBASE_DATABASE_URL 환경변수가 없습니다.');
  const emulator = !!process.env.FIREBASE_DATABASE_EMULATOR_HOST;
  const sa = emulator ? null : readServiceAccount();
  if (!emulator && !sa) throw new Error('Firebase 서비스 계정 환경변수(FIREBASE_SERVICE_ACCOUNT_BASE64)가 없습니다.');
  app = initializeApp({
    projectId: sa?.project_id || process.env.FIREBASE_PROJECT_ID,
    databaseURL,
    ...(sa ? { credential: cert(sa as never) } : {}),
  });
  return app;
}

export const db = () => getDatabase(adminApp());
export const auth = () => getAuth(adminApp());
