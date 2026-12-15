// Vercel Serverless Function: POST /api/rpc
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleRpc } from '../server/rpc.js';

type Req = IncomingMessage & { body?: unknown };

async function readBody(req: Req): Promise<unknown> {
  if (req.body !== undefined) return req.body;
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req: Req, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, message: 'POST only' }));
    return;
  }
  const { status, body } = await handleRpc(await readBody(req), req.headers.authorization);
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

