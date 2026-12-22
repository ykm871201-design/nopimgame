import { describe, it, beforeEach, expect, vi } from 'vitest';
import { handleRpc, cleanupExpiredRooms } from '../server/rpc.js';
import { DEFAULT_SETTINGS, type GameNode, type Room } from '../shared/types.js';
import { createGame } from '../shared/engine.js';
import { DEFAULT_WORDS } from '../shared/words.js';

// 서버 트랜잭션 경계에서만 실패시키는 로컬 대역. 실제 동시성은 load:sim으로 검증한다.
let data: Record<string, any>;
let failPath = '';
let extendOnLock = false;
const parts = (path: string) => path.split('/').filter(Boolean);
function read(path: string) {
  return structuredClone(parts(path).reduce((v, k) => v?.[k], data) ?? null);
}
function write(path: string, value: any) {
  if (path === failPath) {
    failPath = '';
    throw Error('simulated write failure');
  }
  if (value == null && read(path) == null) return;
  const keys = parts(path);
  const last = keys.pop()!;
  const parent = keys.reduce((v, k) => (v[k] ??= {}), data);
  if (value == null) delete parent[last];
  else parent[last] = structuredClone(value);
}
function ref(path = '') {
  let end: number | undefined;
  let limit = Infinity;
  const snap = () => {
    let value = read(path);
    if (end != null) {
      const rooms = Object.entries<Room>(value || {}).filter(([, r]) => r.expiresAt <= end!);
      value = Object.fromEntries(rooms.slice(0, limit));
    }
    return { val: () => value, exists: () => value != null, numChildren: () => Object.keys(value ?? {}).length };
  };
  return {
    get: async () => snap(),
    set: async (v: unknown) => write(path, v),
    remove: async () => write(path, null),
    update: async (changes: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(changes)) write(path ? path + '/' + k : k, v);
    },
    transaction: async (cb: (v: any) => any) => {
      if (extendOnLock && path === 'rooms/r/operation') data.rooms.r.expiresAt = 999;
      const next = cb(read(path));
      if (next !== undefined) write(path, next);
      return { committed: next !== undefined, snapshot: snap() };
    },
    orderByChild() { return this; },
    endAt(n: number) { end = n; return this; },
    limitToFirst(n: number) { limit = n; return this; },
  };
}

vi.mock('../server/admin.js', () => ({
  auth: () => ({ verifyIdToken: async (uid: string) => ({ uid, firebase: { sign_in_provider: 'password' } }) }),
  db: () => ({ ref }),
}));

const call = (action: string, payload = {}, uid = 'teacher') =>
  handleRpc({ roomId: 'r', groupId: 'g1', action, ...payload }, 'Bearer ' + uid);
const join = (uid: string, number = 1) => call('join', { number, code: '123456', name: uid }, uid);
const game = (): GameNode => data.games.r.g1;
beforeEach(() => {
  failPath = '';
  extendOnLock = false;
  const settings = { ...DEFAULT_SETTINGS, orderMode: 'random' as const, timeLimitOn: false };
  const players = ['a', 'b', 'c'].map((uid, i) => ({ uid, number: i + 1, name: uid }));
  const node = createGame({ players, groupName: '1모둠', round: 1, settings, now: Date.now() - 5000,
    pairs: DEFAULT_WORDS.slice(0, 2), rng: () => 0.99 });
  node.pub.instance = 'one';
  data = {
    roomCodes: { '123456': 'r' },
    rooms: { r: { ownerUid: 'teacher', code: '123456', gameIds: { g1: true }, round: 1, status: 'playing',
      expiresAt: Date.now() + 30000, settings } },
    games: { r: { g1: node } }, groups: { r: { g1: { name: '1모둠' } } },
    members: { r: Object.fromEntries(players.map((p) => [p.uid, { ...p, status: 'active', groupId: 'g1' }])) },
  };
});

describe('교실 RPC 복구', () => {
  it('결과 발표 도중 실패해도 다음 호출에서 다시 저장한다', async () => {
    failPath = 'results/r/r1/g1';
    expect((await call('showResults')).status).toBe(503);
    expect(game().pub.phase).toBe('finished');
    expect((await call('showResults')).status).toBe(200);
    expect(data.results.r.r1.g1.endedBy).toBe('forced');
  });
  it('마지막 카드의 결과만 누락된 상태에서도 대기방 복귀 전에 결과를 보전한다', async () => {
    const n = game();
    const slot = n.priv.R.indexOf(n.priv.L[0]);
    await call('flip', { side: 'L', slot: 0 }, 'a');
    await call('flip', { side: 'R', slot }, 'a');
    nudgeClock();
    await call('flip', { side: 'L', slot: 1 }, 'b');
    failPath = 'results/r/r1/g1';
    expect((await call('flip', { side: 'R', slot: 1 - slot, reqId: 'final' }, 'b')).status).toBe(503);
    expect((await call('backToLobby')).status).toBe(200);
    expect(data.results.r.r1.g1.endedBy).toBe('complete');
    expect(read('games/r')).toBeNull();
  });
  it('같은 자리의 다른 요청은 승인 즉시 만료한다', async () => {
    await join('d');
    await join('e');
    const approve = (uid: string) => call('resolveDuplicate', { uid, decision: 'approve' });
    expect((await approve('d')).status).toBe(200);
    expect((await approve('e')).status).toBe(404);
    expect(Object.keys(data.members.r).sort()).toEqual(['b', 'c', 'd']);
    expect(game().pub.turn?.uid).toBe('d');
    expect((await join('d', 2)).status).toBe(400);
    expect(data.members.r.d.number).toBe(1);
  });
  it('이관 실패를 다시 승인하면 차례와 점수가 남는다', async () => {
    game().pub.scores.a = 3;
    await join('d');
    const approve = () => call('resolveDuplicate', { uid: 'd', decision: 'approve' });
    failPath = 'results/r';
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { expect((await approve()).status).toBe(500); } finally { spy.mockRestore(); }
    expect(data.members.r.d.status).toBe('pending');
    expect((await approve()).status).toBe(200);
    expect(game().pub.scores.d).toBe(3);
    expect(game().pub.turn?.uid).toBe('d');
  });
  it('재전송으로 차례, 회차, 초기화가 반복되지 않으며 지난 판 요청을 거절한다', async () => {
    const skip = () => call('skipTurn', { reqId: 'skip', instance: 'one', expectedV: 1 });
    await skip();
    await skip();
    expect(game().pub.turn?.uid).toBe('b');
    const rematch = () => call('rematch', { reqId: 'new', expectedRound: 1 });
    await rematch();
    const first = read('games/r/g1');
    await rematch();
    expect(game()).toEqual(first);
    expect(game().pub.round).toBe(2);
    expect((await skip()).status).toBe(400);
    const reset = () => call('resetGroup', { reqId: 'reset', instance: first.pub.instance });
    await reset();
    const instance = game().pub.instance;
    await reset();
    expect(instance).not.toBe(first.pub.instance);
    expect(game().pub.instance).toBe(instance);
  });
  it('접속 기록이 없어도 20초 유예 뒤에만 넘긴다', async () => {
    const tick = () => call('tick', { v: 1, offlineUid: 'a' }, 'b');
    await tick();
    expect(game().pub.turn?.uid).toBe('a');
    game().pub.startedAt -= 21000;
    await tick();
    expect(game().pub.turn?.uid).toBe('b');
  });
  it('회차별 낱말 원문을 유지한다', async () => {
    await call('rematch');
    const saved = read('roundWords/r/r2');
    expect(Object.keys(saved)).toHaveLength(10);
    data.wordSets = { teacher: { main: { words: { a: { plain: '집', honorific: '댁' }, b: { plain: '밥', honorific: '진지' } } } } };
    await call('rematch');
    expect(read('roundWords/r/r2')).toEqual(saved);
    expect(Object.keys(read('roundWords/r/r3')).sort()).toEqual(['a', 'b']);
  });
  it('만료된 방의 참여를 막고 정리 중 연장된 방은 보존한다', async () => {
    data.rooms.r.expiresAt = 1;
    expect((await join('d')).status).toBe(400);
    extendOnLock = true;
    for (let i = 0; i < 101; i++) data.rooms['room' + i] = { ownerUid: 'teacher', expiresAt: 1 };
    expect(await cleanupExpiredRooms(10)).toEqual({ deleted: 101, remaining: 0 });
    expect(Object.keys(data.rooms)).toEqual(['r']);
  });

  it('놀이를 기본형으로 바꾸면 다음 판부터 적용하고, 결과까지 저장한다', async () => {
    data.rooms.r.settings.wordIds = ['w01', 'w02'];
    expect((await call('setGame', { gameType: 'base' }, 'a')).status).toBe(403);
    expect((await call('setGame', { gameType: 'base' })).status).toBe(200);
    expect(data.rooms.r.gameType).toBe('base');
    expect(data.rooms.r.settings.wordIds).toBeUndefined();

    // 진행 중이던 높임말 판을 초기화하면 여전히 높임말 놀이다.
    await call('resetGroup', { reqId: 'x', instance: 'one' });
    expect(game().pub.gameType).toBe('honorific');

    data.wordSets = { teacher: { base: { words: {
      a: { base: '막다', forms: ['막고', '막으니'] }, b: { base: '높다', forms: ['높고', '높아서'] } } } } };
    expect((await call('rematch')).status).toBe(200);
    expect(game().pub).toMatchObject({ gameType: 'base', pairCount: 2 });
    expect(read('roomWords/r/a')).toMatchObject({ base: '막다' });
    expect(data.rooms.r.lastStart.gameType).toBe('base');

    // 높임말로 되돌려도 진행 중인 기본형 판은 기본형으로 초기화된다.
    await call('setGame', { gameType: 'honorific' });
    await call('resetGroup', { reqId: 'y', instance: game().pub.instance });
    expect(game().pub.gameType).toBe('base');

    for (let i = 0; i < 2; i++) {
      nudgeClock();
      const { priv, pub } = game();
      const uid = pub.turn!.uid;
      const free = priv.L.map((_, slot) => slot).filter((slot) => !pub.claimed?.[`L${slot}`]);
      const mate = free.find((slot) => slot !== free[0] && priv.L[slot] === priv.L[free[0]]);
      await call('flip', { side: 'L', slot: free[0] }, uid);
      await call('flip', { side: 'L', slot: mate }, uid);
      const choice = priv.words[priv.L[free[0]]].base;
      expect((await call('answer', {}, uid)).status).toBe(400);
      const send = () => call('answer', { choice, reqId: 'ans' + i }, uid);
      expect((await send()).status).toBe(200);
      expect((await send()).body).toMatchObject({ dup: true });
    }
    const saved = data.results.r.r2.g1;
    expect(saved).toMatchObject({ gameType: 'base', endedBy: 'complete' });
    const found = Object.values<any>(saved.players).flatMap((p) => p.found);
    expect(found.sort()).toEqual(['a', 'b']);
  });
});

function nudgeClock() {
  game().pub.lockUntil = Date.now() - 100;
}
