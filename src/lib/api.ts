import { auth } from './firebase';

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

export const newReqId = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 36);

/** 서버 API 호출. 네트워크 오류 시 같은 요청 ID로 재시도하므로 서버에서 중복 처리되지 않는다. */
export async function rpc<T = Record<string, unknown>>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new ApiError('unauthenticated', '로그인이 필요해요.');
  const request = JSON.stringify({ action, reqId: newReqId(), ...payload });
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const token = await user.getIdToken(attempt > 0 && lastErr instanceof ApiError && lastErr.status === 401);
      const res = await fetch('/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: request,
      });
      const body = await res.json().catch(() => ({ ok: false, message: '서버 응답을 읽지 못했어요.' }));
      if (!res.ok || !body.ok) {
        const e = new ApiError(body.code || 'error', body.message || '요청을 처리하지 못했어요.', res.status);
        if (res.status === 401 && attempt === 0) {
          lastErr = e;
          continue;
        }
        if (res.status >= 500 && attempt < 2) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        throw e;
      }
      return body as T;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      lastErr = e;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  if (lastErr instanceof ApiError) throw lastErr;
  throw new ApiError('network', '인터넷 연결을 확인해 주세요.');
}
