// Vercel Cron: 하루 한 번 24시간이 지난 방과 학생 데이터를 자동 삭제
import type { IncomingMessage, ServerResponse } from 'node:http';
import { cleanupExpiredRooms } from '../server/rpc.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    res.statusCode = 401;
    res.end('unauthorized');
    return;
  }
  try {
    const r = await cleanupExpiredRooms();
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, ...r }));
  } catch (e) {
    console.error(e);
    res.statusCode = 500;
    res.end(JSON.stringify({ ok: false }));
  }
}
