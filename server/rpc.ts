// 게임 서버 API (Vercel Serverless Function 하나로 모든 요청을 처리해 함수 개수와 콜드 스타트를 줄임)
// 모든 게임 판정·점수·차례 변경은 여기에서 Firebase 트랜잭션으로만 일어난다.

import { randomInt, randomUUID } from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { auth, db } from './admin.js';
import {
  GameError,
  answerBase,
  createGame,
  flip,
  forceEnd,
  foundPairs,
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
  type GameType,
  type Group,
  type GroupResult,
  type Member,
  type Presence,
  type Room,
  type RoomSettings,
  type RoomWord,
  type RpsChoice,
  type Side,
} from '../shared/types.js';
import { DEFAULT_WORDS, type WordPair } from '../shared/words.js';
import { DEFAULT_BASE_WORDS, parseBaseWords } from '../shared/baseWords.js';
import { GAMES, gameTypeOf } from '../shared/games.js';
import { pickBasePairs, pickPairs } from '../shared/pick.js';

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
): Promise<{ node: GameNode; dup: boolean }> {
  const ref = db().ref(`games/${roomId}/${groupId}`);
  let error: unknown = null;
  let missing = false;
  let dup = false;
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
  return { node, dup };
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

/** 놀이 종류에 맞는 선생님 낱말에서 이번 판에 쓸 짝을 고른다. */
async function drawPairs(ownerUid: string, gameType: GameType, settings: RoomSettings) {
  if (gameType === 'honorific') return pickPairs(await teacherWords(ownerUid), settings, rng);
  const custom = parseBaseWords(await getVal(`wordSets/${ownerUid}/base/words`));
  return pickBasePairs(custom ?? DEFAULT_BASE_WORDS, settings, rng);
}

/** 끝난 게임의 결과를 results/{roomId}/{round}/{groupId} 에 저장 (교사 결과 화면·CSV용) */
async function saveResult(roomId: string, groupId: string, raw: GameNode) {
  const node = hydrate(raw);
  const { pub } = node;
  if (pub.phase !== 'finished' || !pub.final) return;
  const found = foundPairs(pub);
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
    gameType: pub.gameType,
    round: pub.round,
    groupName: pub.groupName,
    endedAt: pub.endedAt ?? Date.now(),
    endedBy: pub.final.endedBy,
    players,
  };
  await db().ref(`results/${roomId}/r${pub.round}/${groupId}`).set(result);
}

async function afterGameChange(roomId: string, groupId: string, after: GameNode) {
  if (after?.pub?.phase === 'finished') {
    try {
      await saveResult(roomId, groupId, after);
    } catch {
      throw new HttpError(503, 'save_failed', `${after.pub.groupName} 결과를 저장하지 못했어요. 선생님 화면에서 결과 발표를 다시 눌러 주세요.`);
    }
  }
}

async function gameIds(roomId: string): Promise<string[]> {
  const ids = await getVal<Record<string, boolean>>(`rooms/${roomId}/gameIds`);
  return ids ? Object.keys(ids) : [];
}

async function forEachGame(roomId: string, fn: (node: GameNode) => GameNode) {
  const ids = await gameIds(roomId);
  const changes = await Promise.allSettled(
    ids.map(async (gid) => {
      try {
        const { node } = await txGame(roomId, gid, fn);
        await afterGameChange(roomId, gid, node);
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 404)) throw e;
      }
    }),
  );
  for (const change of changes) if (change.status === 'rejected') throw change.reason;
}

// 교체 전에 기존 판을 동결하고, 종료 후 저장되지 않은 결과를 복구한다.
async function replaceGames(roomId: string, room: Room, updates: Record<string, unknown>) {
  if (!room.gameIds) return db().ref().update(updates);
  try {
    await forEachGame(roomId, (n) => pause(n, Date.now()));
    await db().ref().update(updates);
  } catch (e) {
    if (!room.paused) await forEachGame(roomId, (n) => resume(n, Date.now())).catch(() => {});
    throw e;
  }
}

function buildGame(
  roomId: string,
  room: Room,
  round: number,
  groupId: string,
  group: Group,
  members: Record<string, Member>,
  pairs: WordPair[],
  gameType: GameType,
  now: number,
): GameNode | null {
  const players = Object.entries(members)
    .filter(([, m]) => m.status === 'active' && m.groupId === groupId)
    .map(([uid, m]) => ({ uid, name: m.name, number: m.number }))
    .sort((a, b) => a.number - b.number);
  if (!players.length) return null;
  void roomId;
  const node = createGame({
    gameType,
    round,
    groupName: group.name,
    players,
    pairs,
    settings: normalizeSettings(room.settings),
    now,
    rng,
  });
  node.pub.instance = randomUUID();
  return node;
}

// 한 방의 편성·기기 이관·판 교체만 직렬화한다. 일반 카드 선택은 모둠별로 진행한다.
// 서버리스 요청 제한(15초) 이후에도 남은 잠금은 다음 요청이 회수한다.
async function withRoomOperation<T>(roomId: string, run: () => Promise<T>): Promise<T> {
  const lock = db().ref(`rooms/${roomId}/operation`);
  const id = randomUUID();
  const stop = Date.now() + 6500;
  while (Date.now() < stop) {
    const now = Date.now();
    const attempt = await lock.transaction((cur) =>
      cur && cur.until > now ? cur : { id, until: now + 20000 }, undefined, false);
    if (attempt.snapshot.val()?.id === id) {
      try {
        const room = await getRoom(roomId);
        if (!room.ownerUid) throw notFound('이미 종료된 방이에요.');
        return await run();
      } finally {
        await lock.transaction((cur) => cur?.id === id ? null : cur, undefined, false);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, randomInt(50, 200)));
  }
  throw new HttpError(503, 'busy', '다른 작업이 진행 중이에요. 잠시 후 다시 시도해 주세요.');
}

function checkInstance(n: GameNode, p: Record<string, unknown>) {
  if ((p.instance != null && p.instance !== n.pub.instance) ||
      (p.expectedV != null && p.expectedV !== n.pub.v)) {
    throw bad('게임이 바뀌었어요. 현재 화면에서 다시 선택해 주세요.', 'stale');
  }
}

type Roster = Record<string, Member>;

// 번호의 유일한 원본은 회원 목록이다. 번호 확인과 등록을 같은 트랜잭션으로 처리한다.
async function editRoster(roomId: string, edit: (members: Roster) => void): Promise<Roster> {
  let failure: unknown;
  const ref = db().ref(`members/${roomId}`);
  const res = await ref.transaction((cur: Roster | null) => {
    failure = null;
    const draft = { ...cur };
    try {
      edit(draft);
      return draft;
    } catch (err) {
      failure = err;
      return cur;
    }
  }, undefined, false);
  if (failure) throw failure;
  return res.snapshot.val() || {};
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

  if (room.expiresAt <= ctx.now) throw bad('참여 기간이 끝난 방이에요. 선생님께 새 코드를 받아 주세요.');
  const roster = await editRoster(roomId, (members) => {
    const me = members[ctx.uid];
    if (me?.transferring) throw bad('기기를 교체하는 중이에요.');
    if (me?.status === 'active') {
      if (me.number !== number) throw bad('이미 참여 중이에요. 번호 변경은 선생님께 요청해 주세요.');
      members[ctx.uid] = { ...me, name };
      return;
    }
    if (!me && Object.keys(members).length >= LIMITS.maxMembers) throw bad('방 인원이 가득 찼어요.');
    const holder = Object.keys(members).find((u) => members[u].status === 'active' && members[u].number === number);
    members[ctx.uid] = {
      number, name, groupId: null, ready: false, joinedAt: ctx.now,
      status: holder ? 'pending' : 'active', dupOf: holder ?? null,
    };
  });
  if (!(await getVal(`rooms/${roomId}/ownerUid`))) {
    await db().ref(`members/${roomId}/${ctx.uid}`).remove();
    throw notFound('수업이 종료됐어요.');
  }
  const me = roster[ctx.uid];
  const pres = me.dupOf ? await getVal<Presence>(`presence/${roomId}/${me.dupOf}`) : null;
  return { roomId, status: me.status, existingOnline: !!pres?.online };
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
  const { node, dup } = await txGame(roomId, groupId, (n) => {
    checkInstance(n, p);
    if (p.rpsRound != null && n.pub.rps?.round !== p.rpsRound) throw bad('지난 가위바위보 요청이에요.');
    return submitRps(n, ctx.uid, choice, ctx.now, rng);
  }, {
    uid: ctx.uid,
    reqId: str(p.reqId, 40),
  });
  return { v: node.pub.v, dup };
}

async function flipCard(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const groupId = key(p.groupId);
  const side = p.side === 'R' ? 'R' : ('L' as Side);
  const slot = Math.round(Number(p.slot));
  const { node, dup } = await txGame(roomId, groupId, (n) => {
    checkInstance(n, p);
    return flip(n, ctx.uid, side, slot, ctx.now);
  }, {
    uid: ctx.uid,
    reqId: str(p.reqId, 40),
  });
  await saveIfFinished(roomId, groupId, node);
  return { v: node.pub.v, dup };
}

/** 기본형 놀이: 찾은 짝의 기본형 고르기 */
async function answer(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const groupId = key(p.groupId);
  const choice = str(p.choice, 20);
  if (!choice) throw bad('기본형을 골라 주세요.');
  const { node, dup } = await txGame(roomId, groupId, (n) => {
    checkInstance(n, p);
    return answerBase(n, ctx.uid, choice, ctx.now);
  }, {
    uid: ctx.uid,
    reqId: str(p.reqId, 40),
  });
  await saveIfFinished(roomId, groupId, node);
  return { v: node.pub.v, dup };
}

/** 학생의 마지막 동작으로 끝난 판의 결과를 저장한다. */
async function saveIfFinished(roomId: string, groupId: string, node: GameNode) {
  if (node.pub.phase !== 'finished') return;
  await withRoomOperation(roomId, async () => {
    const live = await getVal<GameNode>(`games/${roomId}/${groupId}`);
    if (live && live.pub.instance === node.pub.instance) await afterGameChange(roomId, groupId, live);
  });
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
  let offlineSince = 0;
  if (offlineUid) {
    const pres = await getVal<Presence>(`presence/${roomId}/${offlineUid}`);
    offlineSince = pres?.lastSeen ?? 0;
    if (pres?.online || ctx.now - (pres?.lastSeen ?? 0) < TIMING.offlineSkipMs) {
      return { stale: true };
    }
  }
  let stale = false;
  try {
    const { node } = await txGame(roomId, groupId, (n) => {
      stale = false;
      if (!isOwner && !n.pub.players?.[ctx.uid]) throw new GameError('not_player', '이 모둠의 참가자가 아니에요.');
      if (n.pub.v !== v || (p.instance && p.instance !== n.pub.instance) ||
          (offlineUid && !offlineSince && ctx.now - n.pub.startedAt < TIMING.offlineSkipMs)) {
        stale = true;
        return n;
      }
      return tick(n, ctx.now, rng, { offlineUid });
    });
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
  const gameType = gameTypeOf(p.gameType);
  const title = (str(p.title, 40) || GAMES[gameType].title).trim();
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
    gameType,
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

/** 다음 판에 할 놀이를 바꾼다. 낱말 목록이 달라지므로 골라 둔 낱말은 전체로 되돌린다. */
async function setGame(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  await requireOwner(ctx, roomId);
  const gameType = gameTypeOf(p.gameType);
  await db().ref(`rooms/${roomId}`).update({ gameType, 'settings/wordIds': null });
  return { gameType };
}

async function startGames(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  await requireOwner(ctx, roomId);
  const [room, members, groups] = await Promise.all([
    getRoom(roomId),
    getVal<Record<string, Member>>(`members/${roomId}`),
    getVal<Record<string, Group>>(`groups/${roomId}`),
  ]);
  const id = str(p.reqId, 64) || randomUUID();
  if (room.lastStart?.id === id) return room.lastStart;
  if (p.expectedRound != null && p.expectedRound !== room.round) throw bad('이미 다음 판이 시작됐어요.');
  if (p.action === 'startGames' && room.status !== 'lobby') throw bad('이미 게임이 시작됐어요.');
  if (p.action === 'rematch' && room.status === 'lobby') throw bad('대기방에서 게임을 시작해 주세요.');
  if (Object.values(members || {}).some((m) => m.transferring)) throw bad('기기 교체를 먼저 마쳐 주세요.');
  if (!groups || !members) throw bad('모둠을 먼저 편성해 주세요.');
  const settings = normalizeSettings(room.settings);
  const gameType = gameTypeOf(room.gameType);
  const { pairs, wanted } = await drawPairs(room.ownerUid, gameType, settings);
  if (pairs.length < 2) throw bad('사용할 낱말이 2쌍 이상 필요해요. 낱말 선택을 확인해 주세요.');
  const round = (room.round || 0) + 1;
  const updates: Record<string, unknown> = {};
  const ids: Record<string, boolean> = {};
  let players = 0;
  for (const [gid, g] of Object.entries(groups)) {
    const node = buildGame(roomId, room, round, gid, g, members, pairs, gameType, ctx.now);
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
    pairs.map((w): [string, RoomWord] => [
      w.id,
      { plain: w.plain, honorific: w.honorific, example: w.example || '', ...(w.base ? { base: w.base } : {}) },
    ]),
  );
  const summary = { id, round, groups: Object.keys(ids).length, players, pairs: pairs.length, wanted, gameType };
  updates[`roundWords/${roomId}/r${round}`] = updates[`roomWords/${roomId}`];
  updates[`rooms/${roomId}/lastStart`] = summary;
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
  await replaceGames(roomId, room, updates);
  return summary;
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
    getVal<Record<string, RoomWord>>(`roomWords/${roomId}`),
  ]);
  if (!group) throw notFound('없는 모둠이에요.');
  if (room.status === 'lobby') throw bad('게임이 시작된 뒤에 초기화할 수 있어요.');
  const current = await getVal<GameNode>(`games/${roomId}/${groupId}`);
  const resetId = str(p.reqId, 64);
  if (current && resetId && current.priv.resetId === resetId) return { ok: true };
  if (current) checkInstance(current, p);
  // 진행 중인 판의 놀이를 그대로 다시 한다. (설정에서 바꾼 놀이는 다음 판부터)
  const gameType = gameTypeOf(current?.pub.gameType ?? room.lastStart?.gameType);
  let pairs: WordPair[];
  if (rw) pairs = Object.entries(rw).map(([id, w]) => ({ id, ...w, difficulty: 1 }));
  else pairs = (await drawPairs(room.ownerUid, gameType, normalizeSettings(room.settings))).pairs;
  let node = buildGame(roomId, room, room.round || 1, groupId, group, members || {}, pairs, gameType, ctx.now);
  if (!node) throw bad('이 모둠에 배정된 학생이 없어요.');
  if (room.paused) node = pause(node, ctx.now);
  if (resetId) node.priv.resetId = resetId;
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
  const { node } = await txGame(roomId, groupId, (n) => {
    checkInstance(n, p);
    return op === 'skip' ? skipTurn(n, ctx.now) : removePlayer(n, target!, ctx.now, rng);
  }, { uid: ctx.uid, reqId: str(p.reqId, 64) });
  await afterGameChange(roomId, groupId, node);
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
  const room = await getRoom(roomId);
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
  await replaceGames(roomId, room, updates);
  return { ok: true };
}

async function resolveDuplicate(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const uid = key(p.uid);
  const decision = p.decision === 'approve' ? 'approve' : 'reject';
  await requireOwner(ctx, roomId);
  const reserved = await editRoster(roomId, (members) => {
    const pm = members[uid];
    if (pm?.status === 'active' && decision === 'approve') return;
    if (pm?.status !== 'pending') throw notFound('이미 처리된 접속 요청이에요.');
    if (decision === 'reject') {
      if (pm.transferring) throw bad('기기 교체를 마치려면 다시 승인해 주세요.');
      delete members[uid];
      return;
    }
    const old = pm.dupOf && members[pm.dupOf];
    if (!old || old.status !== 'active' || old.number !== pm.number) throw bad('기존 자리가 변경됐어요. 다시 참여해 주세요.');
    if (Object.entries(members).some(([u, m]) => u !== uid && m.dupOf === pm.dupOf && m.transferring)) {
      throw bad('진행 중인 기기 교체를 먼저 마쳐 주세요.');
    }
    members[uid] = { ...pm, transferring: true };
  });
  const pm = reserved[uid];
  if (!pm?.transferring || !pm.dupOf) return { ok: true };
  const oldUid = pm.dupOf;
  // 먼저 게임을 이관한다. 실패하면 대기 요청이 남아 같은 승인으로 이어서 처리할 수 있다.
  for (const gid of await gameIds(roomId)) {
    await txGame(roomId, gid, (n) => {
      if (!n.pub.players?.[oldUid]) return n;
      const moved = replaceUidDeep(n, oldUid, uid);
      moved.pub.players[uid].name = pm.name;
      moved.pub.v++;
      return moved;
    });
  }
  await db().ref(`results/${roomId}`).transaction((cur) =>
    cur ? replaceUidDeep(cur, oldUid, uid) : cur, undefined, false);
  await db().ref(`presence/${roomId}/${oldUid}`).remove();
  await editRoster(roomId, (members) => {
    const old = members[oldUid];
    if (!old || old.number !== pm.number || !members[uid]?.transferring) throw bad('기기 교체 상태를 확인해 주세요.');
    members[uid] = { ...old, name: pm.name, ready: false, dupOf: null };
    delete members[oldUid];
    for (const [u, pending] of Object.entries(members)) {
      if (pending.dupOf === oldUid) delete members[u];
    }
  });
  return { ok: true };
}

async function kick(ctx: Ctx, p: Record<string, unknown>) {
  const roomId = key(p.roomId);
  const uid = key(p.uid);
  await requireOwner(ctx, roomId);
  await editRoster(roomId, (members) => {
    if (Object.values(members).some((m) => m.dupOf === uid && m.transferring)) throw bad('기기 교체 승인을 마쳐 주세요.');
    delete members[uid];
    for (const [u, m] of Object.entries(members)) if (m.dupOf === uid) delete members[u];
  });
  await db().ref(`presence/${roomId}/${uid}`).remove();
  await forEachGame(roomId, (n) =>
    n.pub.players?.[uid] && n.pub.phase !== 'finished' && !n.pub.removed?.[uid] ? removePlayer(n, uid, ctx.now, rng) : n);
  return { ok: true };
}

export async function deleteRoomData(roomId: string) {
  const room = await getVal<Room>(`rooms/${roomId}`);
  const updates: Record<string, unknown> = {};
  for (const root of ['rooms', 'members', 'groups', 'games', 'presence', 'seats', 'roomWords', 'roundWords', 'results']) {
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
  answer,
  tick: tickGame,
  createRoom,
  setGame,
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
    const exclusive = ['chooseGroup', 'resolveDuplicate', 'kick', 'setGame', 'startGames', 'rematch', 'resetGroup', 'skipTurn',
      'removePlayer', 'pause', 'resume', 'endAll', 'showResults', 'backToLobby', 'deleteRoom'].includes(action);
    let result: unknown;
    if (exclusive) {
      const roomId = key(payload.roomId);
      if (action === 'chooseGroup') {
        if (!(await getVal(`members/${roomId}/${ctx.uid}`))) throw forbidden();
      } else if (action !== 'deleteRoom') await requireOwner(ctx, roomId);
      if (action === 'deleteRoom' && !(await getVal(`rooms/${roomId}/ownerUid`))) {
        result = await deleteRoom(ctx, payload);
      } else {
        if (action === 'deleteRoom') await requireOwner(ctx, roomId);
        result = await withRoomOperation(roomId, async () => {
          if (payload.expectedRound != null && !['rematch', 'startGames'].includes(action) &&
              (await getRoom(roomId)).round !== payload.expectedRound) throw bad('이미 판이 바뀌었어요.');
          return fn({ ...ctx, now: Date.now() }, payload);
        });
      }
    } else result = await fn(ctx, payload);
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
  const expired = () => db().ref('rooms').orderByChild('expiresAt').endAt(now);
  const stop = Date.now() + 45000;
  let deleted = 0;
  while (Date.now() < stop) {
    const ids = Object.keys((await expired().limitToFirst(100).get()).val() || {});
    if (!ids.length) break;
    for (let i = 0; i < ids.length && Date.now() < stop; i += 8) {
      await Promise.all(ids.slice(i, i + 8).map(async (id) => {
        try {
          await withRoomOperation(id, async () => {
            if ((await getRoom(id)).expiresAt > now) return;
            await deleteRoomData(id);
            deleted++;
          });
        } catch (e) {
          if (!(e instanceof HttpError && e.status === 404)) throw e;
        }
      }));
    }
    if (ids.length < 100) break;
  }
  return { deleted, remaining: (await expired().get()).numChildren() };
}
