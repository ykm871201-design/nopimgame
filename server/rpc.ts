// 게임 서버 API (Vercel Serverless Function 하나로 모든 요청을 처리해 함수 개수와 콜드 스타트를 줄임)
// 모든 게임 판정·점수·차례 변경은 여기에서 Firebase 트랜잭션으로만 일어난다.

import { randomInt } from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { auth, db } from './admin.js';
import {
  GameError,
  createGame,
  flip,
  forceEnd,
  hydrate,
  pause,
  removePlayer,
  replaceUidDeep,
  resume,
  skipTurn,
  submitRps,
  tick,
} from '../shared/engine.js';
import {
  DEFAULT_SETTINGS,
  LIMITS,
  TIMING,
  normalizeSettings,
  type GameNode,
  type Group,
  type GroupResult,
  type Member,
  type Presence,
  type Room,
  type RpsChoice,
  type Side,
} from '../shared/types.js';
import { DEFAULT_WORDS, type WordPair } from '../shared/words.js';
import { pickPairs } from '../shared/pick.js';

const rng = () => randomInt(0, 2 ** 32) / 2 ** 32;
const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const bad = (message: string, code = 'bad_request') => new HttpError(400, code, message);
const forbidden = (message = '권한이 없어요.') => new HttpError(403, 'forbidden', message);
const notFound = (message = '찾을 수 없어요.') => new HttpError(404, 'not_found', message);

interface Ctx {
  uid: string;
  token: DecodedIdToken;
  isTeacher: boolean;
  now: number;
}

// ───────── 공통 도우미 ─────────

const str = (v: unknown, max = 64) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
const key = (v: unknown) => {
  const s = str(v, 64);
  if (!s || /[.#$\[\]\/]/.test(s)) throw bad('잘못된 요청이에요.');
  return s;
};

async function getVal<T>(path: string): Promise<T | null> {
  const snap = await db().ref(path).get();
  return snap.exists() ? (snap.val() as T) : null;
}

const ownerCache = new Map<string, string>();
async function requireOwner(ctx: Ctx, roomId: string): Promise<void> {
  let owner = ownerCache.get(roomId);
  if (!owner) {
    owner = (await getVal<string>(`rooms/${roomId}/ownerUid`)) ?? undefined;
    if (!owner) throw notFound('방을 찾을 수 없어요.');
    ownerCache.set(roomId, owner);
  }
  if (owner !== ctx.uid) throw forbidden('이 방의 선생님만 할 수 있어요.');
}

async function getRoom(roomId: string): Promise<Room> {
  const room = await getVal<Room>(`rooms/${roomId}`);
  if (!room) throw notFound('방을 찾을 수 없어요.');
  return room;
}

/**
 * 게임 노드(공개 상태 pub + 서버 전용 priv)에 대한 트랜잭션.
 * 업데이트 함수는 캐시된 값으로 먼저 실행될 수 있으므로, 오류가 나도 중단(undefined)하지 않고
 * 현재 값을 그대로 돌려줘 서버의 최신 값으로 다시 실행되게 한다.
 */
async function txGame(
  roomId: string,
  groupId: string,
  fn: (node: GameNode) => GameNode,
  opts: { uid?: string; reqId?: string | null } = {},
): Promise<{ node: GameNode; before: GameNode; dup: boolean }> {
  const ref = db().ref(`games/${roomId}/${groupId}`);
  let error: unknown = null;
  let missing = false;
  let dup = false;
  let before: GameNode | null = null;
  const res = await ref.transaction(
    (cur: GameNode | null) => {
      error = null;
      missing = false;
      dup = false;
      if (!cur || !cur.pub) {
        missing = true;
        return cur;
      }
      if (opts.reqId && opts.uid && cur.priv?.reqs?.[opts.uid] === opts.reqId) {
        dup = true;
        return cur;
      }
      try {
        before = cur;
        const next = fn(cur);
        if (opts.reqId && opts.uid) next.priv.reqs = { ...(next.priv.reqs || {}), [opts.uid]: opts.reqId };
        return next;
      } catch (e) {
        error = e;
        return cur;
      }
    },
    undefined,
    false,
  );
  if (missing) throw notFound('이 모둠의 게임이 아직 없어요.');
  if (error) throw error;
  const node = res.snapshot.val() as GameNode;
  return { node, before: before ?? node, dup };
}

async function teacherWords(ownerUid: string): Promise<WordPair[]> {
  const custom = await getVal<Record<string, Omit<WordPair, 'id'>>>(`wordSets/${ownerUid}/main/words`);
  if (!custom) return DEFAULT_WORDS;
  return Object.entries(custom).map(([id, w]) => ({
    id,
    plain: String(w.plain || ''),
    honorific: String(w.honorific || ''),
    example: String(w.example || ''),
    difficulty: ([1, 2, 3].includes(Number(w.difficulty)) ? Number(w.difficulty) : 2) as 1 | 2 | 3,
  }));
}

/** 끝난 게임의 결과를 results/{roomId}/{round}/{groupId} 에 저장 (교사 결과 화면·CSV용) */
async function saveResult(roomId: string, groupId: string, raw: GameNode) {
  const node = hydrate(raw);
  const { pub } = node;
  if (pub.phase !== 'finished' || !pub.final) return;
  const found: Record<string, string[]> = {};
  for (const [k, c] of Object.entries(pub.claimed || {})) {
    if (k.startsWith('L')) (found[c.by] ||= []).push(c.pairId);
  }
  const players: GroupResult['players'] = {};
  for (const r of pub.final.ranking) {
    const st = pub.final.stats[r.uid];
    players[r.uid] = {
      name: pub.players[r.uid]?.name ?? '',
      number: pub.players[r.uid]?.number ?? 0,
      score: r.score,
      rank: r.rank,
      tries: st?.tries ?? 0,
      correct: st?.correct ?? 0,
      found: found[r.uid] ?? [],
      missed: st?.missed ?? {},
    };
  }
  const result: GroupResult = {
    round: pub.round,
    groupName: pub.groupName,
    endedAt: pub.endedAt ?? Date.now(),
    endedBy: pub.final.endedBy,
    players,
  };
  await db().ref(`results/${roomId}/r${pub.round}/${groupId}`).set(result);
}

async function afterGameChange(roomId: string, groupId: string, before: GameNode, after: GameNode) {
  if (after?.pub?.phase === 'finished' && before?.pub?.phase !== 'finished') {
    await saveResult(roomId, groupId, after);
  }
}

async function gameIds(roomId: string): Promise<string[]> {
  const ids = await getVal<Record<string, boolean>>(`rooms/${roomId}/gameIds`);
  return ids ? Object.keys(ids) : [];
}

async function forEachGame(roomId: string, fn: (node: GameNode) => GameNode) {
  const ids = await gameIds(roomId);
  await Promise.all(
    ids.map(async (gid) => {
      try {
        const { node, before } = await txGame(roomId, gid, fn);
        await afterGameChange(roomId, gid, before, node);
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 404)) throw e;
      }
    }),
  );
}

function buildGame(
  roomId: string,
  room: Room,
  round: number,
  groupId: string,
  group: Group,
  members: Record<string, Member>,
  pairs: WordPair[],
  now: number,
): GameNode | null {
  const players = Object.entries(members)
    .filter(([, m]) => m.status === 'active' && m.groupId === groupId)
    .map(([uid, m]) => ({ uid, name: m.name, number: m.number }))
    .sort((a, b) => a.number - b.number);
  if (!players.length) return null;
  void roomId;
  const node = createGame({
    round,
    groupName: group.name,
    players,
    pairs,
    settings: normalizeSettings(room.settings),
    now,
    rng,
  });
  return node;
}

// ───────── 학생 동작 ─────────

async function join(ctx: Ctx, p: Record<string, unknown>) {
  const code = String(p.code ?? '').replace(/\D/g, '');
  const number = Math.round(Number(p.number));
  const name = String(p.name ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (code.length !== 6) throw bad('참여 코드 6자리를 입력해 주세요.');
  if (!Number.isInteger(number) || number < 1 || number > LIMITS.maxNumber) throw bad('번호를 1~99 사이로 입력해 주세요.');
  if (!name || name.length > LIMITS.nameLength) throw bad(`이름을 1~${LIMITS.nameLength}글자로 입력해 주세요.`);

  const roomId = await getVal<string>(`roomCodes/${code}`);
  if (!roomId) throw notFound('참여 코드를 다시 확인해 주세요.');
  const room = await getVal<Room>(`rooms/${roomId}`);
  if (!room) throw notFound('참여 코드를 다시 확인해 주세요.');
  if (room.ownerUid === ctx.uid) throw bad('선생님 계정으로는 학생으로 참여할 수 없어요.');

  const memberRef = db().ref(`members/${roomId}/${ctx.uid}`);
  const existing = (await memberRef.get()).val() as Member | null;
  if (existing && existing.number === number && existing.status === 'active') {
    await memberRef.update({ name });
    return { roomId, status: 'active' as const };
  }

  const seatRef = db().ref(`seats/${roomId}/${number}`);
  const claim = async () =>
    (
      await seatRef.transaction((cur: string | null) => (cur === null || cur === ctx.uid ? ctx.uid : cur), undefined, false)
    ).snapshot.val() as string;

  let holder = await claim();
  if (holder !== ctx.uid) {
    const other = await getVal<Member>(`members/${roomId}/${holder}`);
    if (!other) {
      // 주인 없는 좌석 → 정리 후 다시 시도
      await seatRef.transaction((cur: string | null) => (cur === holder ? ctx.uid : cur), undefined, false);
      holder = await claim();
    }
  }

  if (holder === ctx.uid) {
    if (existing && existing.number !== number) {
      await db()
        .ref(`seats/${roomId}/${existing.number}`)
        .transaction((cur: string | null) => (cur === ctx.uid ? null : cur), undefined, false);
    } else if (!existing) {
      const count = Object.keys((await getVal<Record<string, unknown>>(`members/${roomId}`)) || {}).length;
      if (count >= LIMITS.maxMembers) {
        await seatRef.transaction((cur: string | null) => (cur === ctx.uid ? null : cur), undefined, false);
        throw bad('방 인원이 가득 찼어요.');
      }
    }
    const m: Member = {
      number,
      name,
      groupId: existing?.groupId ?? null,
      ready: false,
      joinedAt: existing?.joinedAt ?? ctx.now,
      status: 'active',
      dupOf: null,
    };
    await memberRef.set(m);
    return { roomId, status: 'active' as const };
  }

  // 같은 번호로 이미 다른 기기가 접속해 있음 → 선생님 확인 대기
  const pres = await getVal<Presence>(`presence/${roomId}/${holder}`);
  const m: Member = {
    number,
    name,
    groupId: null,
    ready: false,
    joinedAt: ctx.now,
    status: 'pending',
    dupOf: holder,
  };
  await memberRef.set(m);
  return { roomId, status: 'pending' as const, existingOnline: !!pres?.online };
}

async function chooseGroup(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const groupId = p.groupId == null ? null : key(p.groupId);
  const room = await getRoom(roomId);
  if (room.groupingMode !== 'self') throw bad('지금은 선생님이 모둠을 정하고 있어요.');
  if (room.groupsLocked || room.status !== 'lobby') throw bad('모둠이 이미 확정되었어요.');
  if (groupId && !(await getVal<Group>(`groups/${roomId}/${groupId}`))) throw notFound('없는 모둠이에요.');
  const cap = normalizeSettings(room.settings).groupSize;
  let error: HttpError | null = null;
  let missing = false;
  await db()
    .ref(`members/${roomId}`)
    .transaction(
      (cur: Record<string, Member> | null) => {
        error = null;
        missing = false;
        if (!cur) return cur;
        const me = cur[ctx.uid];
        if (!me || me.status !== 'active') {
          missing = true;
          return cur;
        }
        if (groupId && me.groupId !== groupId) {
          const n = Object.values(cur).filter((m) => m.status === 'active' && m.groupId === groupId).length;
          if (n >= cap) {
            error = bad('이 모둠은 정원이 다 찼어요. 다른 모둠을 골라 주세요.', 'full');
            return cur;
          }
        }
        cur[ctx.uid] = { ...me, groupId, ready: false };
        return cur;
      },
      undefined,
      false,
    );
  if (missing) throw forbidden('먼저 방에 참여해 주세요.');
  if (error) throw error;
  return { groupId };
}

async function rps(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const groupId = key(p.groupId);
  const choice = String(p.choice) as RpsChoice;
  const { node, before, dup } = await txGame(roomId, groupId, (n) => submitRps(n, ctx.uid, choice, ctx.now, rng), {
    uid: ctx.uid,
    reqId: str(p.reqId, 40),
  });
  await afterGameChange(roomId, groupId, before, node);
  return { v: node.pub.v, dup };
}

async function flipCard(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const groupId = key(p.groupId);
  const side = p.side === 'R' ? 'R' : ('L' as Side);
  const slot = Math.round(Number(p.slot));
  const { node, before, dup } = await txGame(roomId, groupId, (n) => flip(n, ctx.uid, side, slot, ctx.now), {
    uid: ctx.uid,
    reqId: str(p.reqId, 40),
  });
  await afterGameChange(roomId, groupId, before, node);
  return { v: node.pub.v, dup };
}

/** 제한 시간 초과·접속 끊김 처리. 여러 기기가 동시에 불러도 버전(v)이 맞는 첫 요청만 반영된다. */
async function tickGame(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const groupId = key(p.groupId);
  const v = Number(p.v);
  const offlineUid = p.offlineUid ? key(p.offlineUid) : null;
  let isOwner = false;
  try {
    await requireOwner(ctx, roomId);
    isOwner = true;
  } catch {
    /* 학생 */
  }
  if (offlineUid) {
    const pres = await getVal<Presence>(`presence/${roomId}/${offlineUid}`);
    if (pres?.online || ctx.now - (pres?.lastSeen ?? 0) < TIMING.offlineSkipMs) {
      return { stale: true };
    }
  }
  let stale = false;
  try {
    const { node, before } = await txGame(roomId, groupId, (n) => {
      stale = false;
      if (!isOwner && !n.pub.players?.[ctx.uid]) throw new GameError('not_player', '이 모둠의 참가자가 아니에요.');
      if (n.pub.v !== v) {
        stale = true;
        return n;
      }
      return tick(n, ctx.now, rng, { offlineUid });
    });
    await afterGameChange(roomId, groupId, before, node);
    return { stale, v: node.pub.v };
  } catch (e) {
    if (e instanceof GameError && (e.code === 'not_yet' || e.code === 'paused' || e.code === 'not_playing')) {
      return { stale: true };
    }
    throw e;
  }
}

// ───────── 교사 동작 ─────────

function requireTeacher(ctx: Ctx) {
  if (!ctx.isTeacher) throw forbidden('선생님 계정으로 로그인해 주세요.');
}

async function createRoom(ctx: Ctx, p: Record<string, unknown>) {
  requireTeacher(ctx);
  const title = (str(p.title, 40) || '높임말 기억 탐험대').trim();
  const roomId = db().ref('rooms').push().key!;
  let code = '';
  for (let i = 0; i < 25 && !code; i++) {
    const c = String(randomInt(100000, 1000000));
    const r = await db()
      .ref(`roomCodes/${c}`)
      .transaction((cur: string | null) => (cur === null ? roomId : undefined), undefined, false);
    if (r.committed && r.snapshot.val() === roomId) code = c;
  }
  if (!code) throw new HttpError(500, 'code', '참여 코드를 만들지 못했어요. 다시 시도해 주세요.');
  const prefs = await getVal<Partial<typeof DEFAULT_SETTINGS>>(`teacherPrefs/${ctx.uid}/settings`);
  const room: Room = {
    code,
    title,
    ownerUid: ctx.uid,
    ownerName: String(ctx.token.name || ctx.token.email || '선생님'),
    createdAt: ctx.now,
    expiresAt: ctx.now + ROOM_TTL_MS,
    status: 'lobby',
    groupingMode: 'random',
    groupsLocked: false,
    settings: normalizeSettings(prefs ?? DEFAULT_SETTINGS),
    paused: false,
    pausedAt: null,
    round: 0,
  };
  await db()
    .ref()
    .update({
      [`rooms/${roomId}`]: room,
      [`teacherRooms/${ctx.uid}/${roomId}`]: { title, code, createdAt: ctx.now },
    });
  ownerCache.set(roomId, ctx.uid);
  return { roomId, code };
}

async function startGames(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  await requireOwner(ctx, roomId);
  const [room, members, groups] = await Promise.all([
    getRoom(roomId),
    getVal<Record<string, Member>>(`members/${roomId}`),
    getVal<Record<string, Group>>(`groups/${roomId}`),
  ]);
  if (!groups || !members) throw bad('모둠을 먼저 편성해 주세요.');
  const settings = normalizeSettings(room.settings);
  const words = await teacherWords(room.ownerUid);
  const { pairs, wanted } = pickPairs(words, settings, rng);
  if (pairs.length < 2) throw bad('사용할 낱말이 2쌍 이상 필요해요. 낱말 선택을 확인해 주세요.');
  const round = (room.round || 0) + 1;
  const updates: Record<string, unknown> = {};
  const ids: Record<string, boolean> = {};
  let players = 0;
  for (const [gid, g] of Object.entries(groups)) {
    const node = buildGame(roomId, room, round, gid, g, members, pairs, ctx.now);
    if (!node) continue;
    updates[`games/${roomId}/${gid}`] = node;
    ids[gid] = true;
    players += Object.keys(node.pub.players).length;
  }
  if (!players) throw bad('모둠에 배정된 학생이 없어요.');
  // 이전 판 게임 정리
  const old = await gameIds(roomId);
  for (const gid of old) if (!ids[gid]) updates[`games/${roomId}/${gid}`] = null;
  updates[`roomWords/${roomId}`] = Object.fromEntries(
    pairs.map((w) => [w.id, { plain: w.plain, honorific: w.honorific, example: w.example || '' }]),
  );
  Object.assign(updates, {
    [`rooms/${roomId}/status`]: 'playing',
    [`rooms/${roomId}/round`]: round,
    [`rooms/${roomId}/paused`]: false,
    [`rooms/${roomId}/pausedAt`]: null,
    [`rooms/${roomId}/groupsLocked`]: true,
    [`rooms/${roomId}/gameIds`]: ids,
    [`rooms/${roomId}/expiresAt`]: ctx.now + ROOM_TTL_MS,
    [`teacherPrefs/${ctx.uid}/settings`]: { ...settings, wordIds: null },
  });
  await db().ref().update(updates);
  return { round, groups: Object.keys(ids).length, players, pairs: pairs.length, wanted };
}

async function setPaused(ctx: Ctx, p: Record<string, unknown>, paused: boolean) {
  const roomId = key(p.roomId);
  await requireOwner(ctx, roomId);
  await db()
    .ref(`rooms/${roomId}`)
    .update({ paused, pausedAt: paused ? ctx.now : null });
  await forEachGame(roomId, (n) => (paused ? pause(n, ctx.now) : resume(n, ctx.now)));
  return { paused };
}

async function resetGroup(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const groupId = key(p.groupId);
  await requireOwner(ctx, roomId);
  const [room, members, group, rw] = await Promise.all([
    getRoom(roomId),
    getVal<Record<string, Member>>(`members/${roomId}`),
    getVal<Group>(`groups/${roomId}/${groupId}`),
    getVal<Record<string, { plain: string; honorific: string; example: string }>>(`roomWords/${roomId}`),
  ]);
  if (!group) throw notFound('없는 모둠이에요.');
  if (room.status === 'lobby') throw bad('게임이 시작된 뒤에 초기화할 수 있어요.');
  let pairs: WordPair[];
  if (rw) pairs = Object.entries(rw).map(([id, w]) => ({ id, ...w, difficulty: 1 }));
  else pairs = pickPairs(await teacherWords(room.ownerUid), normalizeSettings(room.settings), rng).pairs;
  let node = buildGame(roomId, room, room.round || 1, groupId, group, members || {}, pairs, ctx.now);
  if (!node) throw bad('이 모둠에 배정된 학생이 없어요.');
  if (room.paused) node = pause(node, ctx.now);
  node.pub.event = { id: node.pub.v, type: 'reset', at: ctx.now };
  await db()
    .ref()
    .update({
      [`games/${roomId}/${groupId}`]: node,
      [`rooms/${roomId}/gameIds/${groupId}`]: true,
      [`results/${roomId}/r${room.round || 1}/${groupId}`]: null,
      [`rooms/${roomId}/status`]: 'playing',
    });
  return { ok: true };
}

async function teacherGameOp(ctx: Ctx, p: Record<string, unknown>, op: 'skip' | 'remove') {
  const roomId = key(p.roomId);
  const groupId = key(p.groupId);
  await requireOwner(ctx, roomId);
  const target = op === 'remove' ? key(p.uid) : null;
  const { node, before } = await txGame(roomId, groupId, (n) =>
    op === 'skip' ? skipTurn(n, ctx.now) : removePlayer(n, target!, ctx.now, rng),
  );
  await afterGameChange(roomId, groupId, before, node);
  return { v: node.pub.v };
}

async function endAll(ctx: Ctx, p: Record<string, unknown>, showResults: boolean) {
  const roomId = key(p.roomId);
  await requireOwner(ctx, roomId);
  await forEachGame(roomId, (n) => forceEnd(n, ctx.now));
  await db()
    .ref(`rooms/${roomId}`)
    .update({ paused: false, pausedAt: null, ...(showResults ? { status: 'results' } : {}) });
  return { ok: true };
}

async function backToLobby(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  await requireOwner(ctx, roomId);
  const members = (await getVal<Record<string, Member>>(`members/${roomId}`)) || {};
  const updates: Record<string, unknown> = {
    [`games/${roomId}`]: null,
    [`rooms/${roomId}/status`]: 'lobby',
    [`rooms/${roomId}/groupsLocked`]: false,
    [`rooms/${roomId}/paused`]: false,
    [`rooms/${roomId}/pausedAt`]: null,
    [`rooms/${roomId}/gameIds`]: null,
  };
  for (const uid of Object.keys(members)) updates[`members/${roomId}/${uid}/ready`] = false;
  await db().ref().update(updates);
  return { ok: true };
}

async function resolveDuplicate(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const uid = key(p.uid);
  const decision = p.decision === 'approve' ? 'approve' : 'reject';
  await requireOwner(ctx, roomId);
  const pm = await getVal<Member>(`members/${roomId}/${uid}`);
  if (!pm || pm.status !== 'pending') throw notFound('대기 중인 접속 요청이 없어요.');
  if (decision === 'reject') {
    await db().ref(`members/${roomId}/${uid}`).remove();
    return { ok: true };
  }
  const oldUid = pm.dupOf || null;
  const om = oldUid ? await getVal<Member>(`members/${roomId}/${oldUid}`) : null;
  const merged: Member = om
    ? { ...om, name: pm.name, status: 'active', dupOf: null, ready: false }
    : { ...pm, status: 'active', dupOf: null };
  const updates: Record<string, unknown> = {
    [`members/${roomId}/${uid}`]: merged,
    [`seats/${roomId}/${merged.number}`]: uid,
  };
  if (oldUid) {
    updates[`members/${roomId}/${oldUid}`] = null;
    updates[`presence/${roomId}/${oldUid}`] = null;
  }
  await db().ref().update(updates);
  if (oldUid) {
    // 진행 중인 게임과 결과에서 기존 기기의 uid를 새 기기로 바꿔 점수·차례를 이어 간다.
    for (const gid of await gameIds(roomId)) {
      try {
        await txGame(roomId, gid, (n) => (n.pub.players?.[oldUid] ? replaceUidDeep(n, oldUid, uid) : n));
      } catch {
        /* 게임 없음 */
      }
    }
    const results = await getVal<unknown>(`results/${roomId}`);
    if (results && JSON.stringify(results).includes(oldUid)) {
      await db().ref(`results/${roomId}`).set(replaceUidDeep(results, oldUid, uid));
    }
  }
  return { ok: true };
}

async function kick(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const uid = key(p.uid);
  await requireOwner(ctx, roomId);
  const m = await getVal<Member>(`members/${roomId}/${uid}`);
  if (!m) return { ok: true };
  const updates: Record<string, unknown> = {
    [`members/${roomId}/${uid}`]: null,
    [`presence/${roomId}/${uid}`]: null,
  };
  const seat = await getVal<string>(`seats/${roomId}/${m.number}`);
  if (seat === uid) updates[`seats/${roomId}/${m.number}`] = null;
  await db().ref().update(updates);
  // 같은 번호로 대기 중인 요청이 있으면 자동 승인할 수 있도록 dupOf 해제
  const members = (await getVal<Record<string, Member>>(`members/${roomId}`)) || {};
  for (const [puid, pm] of Object.entries(members)) {
    if (pm.status === 'pending' && pm.dupOf === uid) await db().ref(`members/${roomId}/${puid}/dupOf`).set(null);
  }
  for (const gid of await gameIds(roomId)) {
    try {
      const { node, before } = await txGame(roomId, gid, (n) =>
        n.pub.players?.[uid] && n.pub.phase !== 'finished' && !n.pub.removed?.[uid] ? removePlayer(n, uid, ctx.now, rng) : n,
      );
      await afterGameChange(roomId, gid, before, node);
    } catch {
      /* 무시 */
    }
  }
  return { ok: true };
}

export async function deleteRoomData(roomId: string) {
  const room = await getVal<Room>(`rooms/${roomId}`);
  const updates: Record<string, unknown> = {};
  for (const root of ['rooms', 'members', 'groups', 'games', 'presence', 'seats', 'roomWords', 'results']) {
    updates[`${root}/${roomId}`] = null;
  }
  if (room?.code) {
    const owner = await getVal<string>(`roomCodes/${room.code}`);
    if (owner === roomId) updates[`roomCodes/${room.code}`] = null;
  }
  if (room?.ownerUid) updates[`teacherRooms/${room.ownerUid}/${roomId}`] = null;
  await db().ref().update(updates);
  ownerCache.delete(roomId);
}

async function deleteRoom(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  try {
    await requireOwner(ctx, roomId);
  } catch (e) {
    // 이미 지워진 방이면 목록만 정리
    if (e instanceof HttpError && e.status === 404) {
      await db().ref(`teacherRooms/${ctx.uid}/${roomId}`).remove();
      return { ok: true };
    }
    throw e;
  }
  await deleteRoomData(roomId);
  return { ok: true };
}

// ───────── 진입점 ─────────

const ACTIONS: Record<string, (ctx: Ctx, p: Record<string, unknown>) => Promise<unknown>> = {
  join,
  chooseGroup,
  rps,
  flip: flipCard,
  tick: tickGame,
  createRoom,
  startGames,
  rematch: startGames,
  pause: (c, p) => setPaused(c, p, true),
  resume: (c, p) => setPaused(c, p, false),
  resetGroup,
  skipTurn: (c, p) => teacherGameOp(c, p, 'skip'),
  removePlayer: (c, p) => teacherGameOp(c, p, 'remove'),
  endAll: (c, p) => endAll(c, p, false),
  showResults: (c, p) => endAll(c, p, true),
  backToLobby,
  resolveDuplicate,
  kick,
  deleteRoom,
};

function teacherAllowed(token: DecodedIdToken): boolean {
  if (token.firebase?.sign_in_provider === 'anonymous') return false;
  const allow = (process.env.TEACHER_EMAIL_ALLOWLIST || '').trim();
  if (!allow) return true;
  const email = String(token.email || '').toLowerCase();
  return allow
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((rule) => (rule.startsWith('@') ? email.endsWith(rule) : email === rule));
}

export async function handleRpc(
  body: unknown,
  authorization: string | undefined,
): Promise<{ status: number; body: unknown }> {
  try {
    const m = /^Bearer (.+)$/.exec(authorization || '');
    if (!m) throw new HttpError(401, 'unauthenticated', '로그인이 필요해요.');
    let token: DecodedIdToken;
    try {
      token = await auth().verifyIdToken(m[1]);
    } catch {
      throw new HttpError(401, 'unauthenticated', '로그인 정보가 만료되었어요. 새로고침해 주세요.');
    }
    const payload = (typeof body === 'string' ? JSON.parse(body || '{}') : body || {}) as Record<string, unknown>;
    const action = String(payload.action || '');
    const fn = ACTIONS[action];
    if (!fn) throw bad('알 수 없는 요청이에요.');
    const ctx: Ctx = { uid: token.uid, token, isTeacher: teacherAllowed(token), now: Date.now() };
    const result = await fn(ctx, payload);
    return { status: 200, body: { ok: true, ...(result as object) } };
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, body: { ok: false, code: e.code, message: e.message } };
    if (e instanceof GameError) return { status: 409, body: { ok: false, code: e.code, message: e.message } };
    console.error('[rpc] unexpected error', e);
    return { status: 500, body: { ok: false, code: 'internal', message: '서버에서 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.' } };
  }
}

/** 오래된 방 정리 (Vercel Cron에서 하루 한 번 호출) */
export async function cleanupExpiredRooms(now = Date.now()) {
  const snap = await db().ref('rooms').orderByChild('expiresAt').endAt(now).limitToFirst(100).get();
  const ids = Object.keys(snap.val() || {});
  for (const id of ids) await deleteRoomData(id);
  return { deleted: ids.length };
}
