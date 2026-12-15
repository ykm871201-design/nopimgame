// 높임말 기억 놀이 게임 엔진 (순수 함수)
// 서버(Vercel API)에서 Firebase 트랜잭션 안에서만 호출한다.
// 모든 함수는 입력 노드를 복제한 뒤 수정한 새 노드를 돌려준다.

import {
  TIMING,
  slotKey,
  type GameNode,
  type GamePub,
  type GamePriv,
  type PlayerStat,
  type RoomSettings,
  type RpsChoice,
  type Side,
  type FinalResult,
} from './types.js';

export type Rng = () => number;

export class GameError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const MESSAGES: Record<string, string> = {
  not_player: '이 모둠의 게임 참가자가 아니에요.',
  not_playing: '지금은 카드를 고를 수 없어요.',
  paused: '선생님이 게임을 잠시 멈췄어요.',
  not_your_turn: '지금은 친구의 차례예요.',
  locked: '카드가 뒤집히는 중이에요. 잠깐만 기다려요.',
  bad_slot: '없는 카드예요.',
  claimed: '이미 가져간 카드예요.',
  side_done: '이 줄에서는 이미 카드를 골랐어요. 다른 색 카드를 골라 봐요.',
  time_over: '시간이 지났어요.',
  not_rps: '지금은 가위바위보 시간이 아니에요.',
  not_in_rps: '이번 판 가위바위보에는 참여하지 않아요.',
  rps_wait: '결과를 확인하는 중이에요.',
  not_yet: '아직 시간이 남았어요.',
  finished: '이미 끝난 게임이에요.',
};

const err = (code: string) => new GameError(code, MESSAGES[code] ?? code);

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const emptyStat = (): PlayerStat => ({ tries: 0, correct: 0, missed: {} });

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? (Object.values(v) as T[]) : []);

/** Firebase는 빈 객체·빈 배열·null 을 저장하지 않으므로, 읽은 공개 상태를 기본값으로 채운다. (클라이언트도 사용) */
export function hydratePub(raw: unknown): GamePub {
  const p = (raw || {}) as GamePub;
  p.players = p.players || {};
  p.order = arr<string>(p.order);
  p.removed = p.removed || {};
  p.turn = p.turn || null;
  if (p.turn) {
    p.turn.L = p.turn.L || null;
    p.turn.R = p.turn.R || null;
    p.turn.deadline = p.turn.deadline ?? null;
  }
  p.reveal = p.reveal || null;
  p.claimed = p.claimed || {};
  p.scores = p.scores || {};
  for (const uid of Object.keys(p.players)) p.scores[uid] = p.scores[uid] || 0;
  p.rps = p.rps || null;
  if (p.rps) {
    p.rps.players = arr<string>(p.rps.players);
    p.rps.submitted = p.rps.submitted || {};
    p.rps.last = p.rps.last || null;
    if (p.rps.last) {
      p.rps.last.choices = p.rps.last.choices || {};
      p.rps.last.winners = arr<string>(p.rps.last.winners);
      p.rps.last.auto = p.rps.last.auto || {};
    }
  }
  p.preview = p.preview || null;
  if (p.preview) p.preview = { L: arr<string>(p.preview.L), R: arr<string>(p.preview.R) };
  p.paused = !!p.paused;
  p.pausedAt = p.pausedAt ?? null;
  p.timeLimit = p.timeLimit ?? null;
  p.endedAt = p.endedAt ?? null;
  p.event = p.event || null;
  p.final = p.final || null;
  if (p.final) {
    p.final.ranking = arr(p.final.ranking);
    p.final.winners = arr<string>(p.final.winners);
    p.final.stats = p.final.stats || {};
    for (const st of Object.values(p.final.stats)) st.missed = st.missed || {};
  }
  p.introUntil = p.introUntil || 0;
  p.previewMs = p.previewMs || 0;
  p.previewUntil = p.previewUntil || 0;
  p.lockUntil = p.lockUntil || 0;
  return p;
}

export function hydrate(raw: unknown): GameNode {
  const n = structuredClone(raw) as GameNode;
  n.pub = hydratePub(n.pub);
  const p = n.pub;
  const q = n.priv as GamePriv;
  q.L = arr<string>(q.L);
  q.R = arr<string>(q.R);
  q.words = q.words || {};
  q.rpsChoices = q.rpsChoices || {};
  q.stats = q.stats || {};
  for (const uid of Object.keys(p.players)) {
    const s = q.stats[uid] || emptyStat();
    s.missed = s.missed || {};
    q.stats[uid] = s;
  }
  q.reqs = q.reqs || {};
  return n;
}

export interface CreateGameInput {
  round: number;
  groupName: string;
  players: { uid: string; name: string; number: number }[];
  pairs: { id: string; plain: string; honorific: string }[];
  settings: RoomSettings;
  now: number;
  rng: Rng;
}

export function createGame(input: CreateGameInput): GameNode {
  const { round, groupName, players, pairs, settings, now, rng } = input;
  const ids = pairs.map((p) => p.id);
  const words: GamePriv['words'] = {};
  for (const p of pairs) words[p.id] = { plain: p.plain, honorific: p.honorific };
  const pub: GamePub = {
    v: 1,
    round,
    groupName,
    phase: 'rps',
    pairCount: pairs.length,
    players: Object.fromEntries(players.map((p) => [p.uid, { name: p.name, number: p.number }])),
    order: [],
    removed: {},
    turn: null,
    lockUntil: 0,
    reveal: null,
    claimed: {},
    scores: Object.fromEntries(players.map((p) => [p.uid, 0])),
    rps: null,
    introUntil: 0,
    previewMs: settings.previewOn ? settings.previewSeconds * 1000 : 0,
    previewUntil: 0,
    preview: null,
    paused: false,
    pausedAt: null,
    timeLimit: settings.timeLimitOn ? settings.turnSeconds : null,
    bonusTurn: settings.bonusTurn,
    startedAt: now,
    endedAt: null,
    event: { id: 1, type: 'start', at: now },
    final: null,
  };
  const priv: GamePriv = {
    L: shuffle(ids, rng),
    R: shuffle(ids, rng),
    words,
    rpsChoices: {},
    stats: Object.fromEntries(players.map((p) => [p.uid, emptyStat()])),
    reqs: {},
  };
  const node: GameNode = { pub, priv };
  const uids = players.map((p) => p.uid);
  if (settings.orderMode === 'random' || uids.length <= 1) {
    beginPlaying(node, shuffle(uids, rng), now);
  } else {
    pub.rps = {
      round: 1,
      players: uids,
      submitted: {},
      openAt: now + 1200,
      deadline: now + 1200 + TIMING.rpsSeconds * 1000,
      last: null,
    };
  }
  return node;
}

function setTurn(pub: GamePub, uid: string | null, startAt: number) {
  if (!uid) {
    pub.turn = null;
    return;
  }
  pub.turn = {
    uid,
    startedAt: startAt,
    deadline: pub.timeLimit ? startAt + pub.timeLimit * 1000 : null,
    L: null,
    R: null,
  };
}

/** 순서가 정해진 뒤 놀이를 시작한다. introFrom 시각부터 순서 발표 → (미리 보기) → 첫 차례 */
function beginPlaying(node: GameNode, order: string[], introFrom: number) {
  const { pub, priv } = node;
  pub.phase = 'playing';
  pub.order = order;
  pub.introUntil = introFrom + TIMING.orderAnnounceMs;
  pub.previewUntil = pub.introUntil + pub.previewMs;
  pub.preview =
    pub.previewMs > 0
      ? { L: priv.L.map((id) => priv.words[id].plain), R: priv.R.map((id) => priv.words[id].honorific) }
      : null;
  pub.lockUntil = pub.previewUntil;
  setTurn(pub, activeOrder(pub)[0] ?? null, pub.previewUntil);
}

export const activeOrder = (pub: GamePub) => pub.order.filter((u) => !pub.removed?.[u]);

export function nextUid(pub: GamePub, from: string): string | null {
  const order = pub.order;
  const n = order.length;
  const i = order.indexOf(from);
  for (let k = 1; k <= n; k++) {
    const cand = order[(((i < 0 ? -1 : i) + k) % n + n) % n];
    if (!pub.removed?.[cand]) return cand;
  }
  return null;
}

function bump(pub: GamePub) {
  pub.v += 1;
}

const baseTime = (pub: GamePub, now: number) => (pub.paused && pub.pausedAt ? pub.pausedAt : now);

// ───────── 가위바위보 ─────────

const BEATS: Record<RpsChoice, RpsChoice> = { rock: 'scissors', scissors: 'paper', paper: 'rock' };
const CHOICES: RpsChoice[] = ['rock', 'paper', 'scissors'];

export function judgeRps(players: string[], choices: Record<string, RpsChoice>) {
  if (players.length <= 1) return { outcome: 'decided' as const, winners: players.slice() };
  const shapes = new Set(players.map((p) => choices[p]));
  if (shapes.size !== 2) return { outcome: 'draw' as const, winners: [] as string[] };
  const [a, b] = [...shapes] as RpsChoice[];
  const win = BEATS[a] === b ? a : b;
  const winners = players.filter((p) => choices[p] === win);
  return { outcome: winners.length === 1 ? ('decided' as const) : ('narrow' as const), winners };
}

function resolveRps(node: GameNode, now: number, rng: Rng, auto: Record<string, boolean>) {
  const { pub, priv } = node;
  const rps = pub.rps!;
  const choices: Record<string, RpsChoice> = {};
  for (const p of rps.players) {
    const choice = priv.rpsChoices?.[p];
    if (choice) choices[p] = choice; // 미제출 상태로 한 명만 남은 경우
  }
  const { outcome, winners } = judgeRps(rps.players, choices);
  rps.last = { choices, winners, outcome, auto };
  priv.rpsChoices = {};
  rps.submitted = {};
  rps.openAt = now + TIMING.rpsResultMs;
  if (outcome === 'decided') {
    const first = winners[0];
    const others = shuffle(
      activeOrderFromPlayers(pub).filter((u) => u !== first),
      rng,
    );
    beginPlaying(node, [first, ...others], rps.openAt);
  } else {
    rps.round += 1;
    rps.players = outcome === 'draw' ? rps.players : winners;
    rps.deadline = rps.openAt + TIMING.rpsSeconds * 1000;
  }
}

const activeOrderFromPlayers = (pub: GamePub) =>
  Object.keys(pub.players).filter((u) => !pub.removed?.[u]);

export function submitRps(raw: GameNode, uid: string, choice: RpsChoice, now: number, rng: Rng): GameNode {
  const node = hydrate(raw);
  const { pub, priv } = node;
  if (!pub.players[uid] || pub.removed?.[uid]) throw err('not_player');
  if (pub.phase !== 'rps' || !pub.rps) throw err('not_rps');
  if (pub.paused) throw err('paused');
  if (!CHOICES.includes(choice)) throw err('not_rps');
  const rps = pub.rps;
  if (!rps.players.includes(uid)) throw err('not_in_rps');
  if (now < rps.openAt) throw err('rps_wait');
  if (now >= rps.deadline) throw err('time_over');
  if (rps.submitted[uid]) return node; // 이미 냄 (변경 없음)
  priv.rpsChoices![uid] = choice;
  rps.submitted[uid] = true;
  if (rps.players.every((p) => rps.submitted[p])) resolveRps(node, now, rng, {});
  bump(pub);
  return node;
}

// ───────── 카드 뒤집기 ─────────

export function flip(raw: GameNode, uid: string, side: Side, slot: number, now: number): GameNode {
  const node = hydrate(raw);
  const { pub, priv } = node;
  if (!pub.players[uid]) throw err('not_player');
  if (pub.phase === 'finished') throw err('finished');
  if (pub.phase !== 'playing' || !pub.turn) throw err('not_playing');
  if (pub.paused) throw err('paused');
  if (pub.turn.uid !== uid) throw err('not_your_turn');
  if (now < pub.lockUntil - TIMING.lockToleranceMs) throw err('locked');
  if (pub.turn.deadline && now > pub.turn.deadline + 800) throw err('time_over');
  if ((side !== 'L' && side !== 'R') || !Number.isInteger(slot) || slot < 0 || slot >= priv[side].length)
    throw err('bad_slot');
  if (pub.claimed![slotKey(side, slot)]) throw err('claimed');
  if (pub.turn[side]) throw err('side_done');

  // 이전 공개 정보 정리 (이미 화면에서 뒤집힌 카드의 낱말은 더 이상 남겨 두지 않는다)
  pub.reveal = null;
  pub.preview = null;
  pub.event = null;

  const pairId = priv[side][slot];
  const word = side === 'L' ? priv.words[pairId].plain : priv.words[pairId].honorific;
  pub.turn[side] = { slot, word };

  const { L, R } = pub.turn;
  if (L && R) {
    const pl = priv.L[L.slot];
    const pr = priv.R[R.slot];
    // 같은 짝(ID)이거나, 낱말 글자가 같은 짝이면 정답 (교사가 겹치는 낱말을 넣은 경우 대비)
    const ok = pl === pr || priv.words[pl].plain === priv.words[pr].plain;
    const stat = priv.stats[uid] || (priv.stats[uid] = emptyStat());
    stat.tries += 1;
    const hideAt = now + (ok ? TIMING.matchShowMs : TIMING.missShowMs);
    pub.reveal = { id: pub.v + 1, by: uid, L, R, ok, hideAt };
    if (ok) {
      stat.correct += 1;
      pub.scores[uid] = (pub.scores[uid] || 0) + 1;
      pub.claimed![slotKey('L', L.slot)] = { by: uid, word: L.word, pairId: pl, at: now };
      pub.claimed![slotKey('R', R.slot)] = { by: uid, word: R.word, pairId: pr, at: now };
    } else {
      stat.missed[pl] = (stat.missed[pl] || 0) + 1;
      stat.missed[pr] = (stat.missed[pr] || 0) + 1;
    }
    pub.lockUntil = hideAt;
    if (Object.keys(pub.claimed!).length >= pub.pairCount * 2) {
      finish(node, hideAt, 'complete');
    } else {
      const next = ok && pub.bonusTurn ? uid : nextUid(pub, uid);
      setTurn(pub, next, hideAt);
    }
  }
  bump(pub);
  return node;
}

// ───────── 시간 초과 / 접속 끊김 처리 ─────────

export function tick(
  raw: GameNode,
  now: number,
  rng: Rng,
  opts: { offlineUid?: string | null } = {},
): GameNode {
  const node = hydrate(raw);
  const { pub, priv } = node;
  if (pub.paused) throw err('paused');
  if (pub.phase === 'rps' && pub.rps) {
    if (now < pub.rps.deadline) throw err('not_yet');
    const auto: Record<string, boolean> = {};
    for (const p of pub.rps.players) {
      if (!priv.rpsChoices![p]) {
        priv.rpsChoices![p] = CHOICES[Math.floor(rng() * 3)];
        auto[p] = true;
      }
    }
    resolveRps(node, now, rng, auto);
    bump(pub);
    return node;
  }
  if (pub.phase !== 'playing' || !pub.turn) throw err('not_playing');
  const turn = pub.turn;
  const timedOut = turn.deadline != null && now >= turn.deadline - 250;
  const offline = !!opts.offlineUid && opts.offlineUid === turn.uid && now >= pub.lockUntil;
  if (!timedOut && !offline) throw err('not_yet');
  pub.reveal = null;
  pub.preview = null;
  pub.event = { id: pub.v + 1, type: timedOut ? 'timeout' : 'offline-skip', uid: turn.uid, at: now };
  const start = now + TIMING.timeoutPauseMs;
  pub.lockUntil = start;
  setTurn(pub, nextUid(pub, turn.uid), start);
  bump(pub);
  return node;
}

// ───────── 교사 제어 ─────────

export function skipTurn(raw: GameNode, now: number): GameNode {
  const node = hydrate(raw);
  const { pub } = node;
  if (pub.phase !== 'playing' || !pub.turn) throw err('not_playing');
  const base = baseTime(pub, now);
  const from = pub.turn.uid;
  pub.reveal = null;
  pub.event = { id: pub.v + 1, type: 'skip', uid: from, at: base };
  const start = Math.max(base + TIMING.timeoutPauseMs, pub.lockUntil);
  pub.lockUntil = start;
  setTurn(pub, nextUid(pub, from), start);
  bump(pub);
  return node;
}

export function removePlayer(raw: GameNode, uid: string, now: number, rng: Rng): GameNode {
  const node = hydrate(raw);
  const { pub, priv } = node;
  if (!pub.players[uid]) throw err('not_player');
  if (pub.phase === 'finished') throw err('finished');
  pub.removed![uid] = true;
  const base = baseTime(pub, now);
  const active = activeOrderFromPlayers(pub);
  if (active.length === 0) {
    finish(node, base, 'forced');
    bump(pub);
    return node;
  }
  pub.event = { id: pub.v + 1, type: 'removed', uid, at: base };
  if (pub.phase === 'rps' && pub.rps) {
    const rps = pub.rps;
    rps.players = rps.players.filter((p) => p !== uid);
    delete rps.submitted[uid];
    delete priv.rpsChoices![uid];
    if (rps.players.length === 0) rps.players = active;
    if (rps.players.length === 1 || rps.players.every((p) => rps.submitted[p])) resolveRps(node, base, rng, {});
  } else if (pub.phase === 'playing' && pub.turn?.uid === uid) {
    const start = Math.max(base + TIMING.timeoutPauseMs, pub.lockUntil);
    pub.lockUntil = start;
    setTurn(pub, nextUid(pub, uid), start);
  }
  bump(pub);
  return node;
}

export function pause(raw: GameNode, now: number): GameNode {
  const node = hydrate(raw);
  if (node.pub.paused || node.pub.phase === 'finished') return node;
  node.pub.paused = true;
  node.pub.pausedAt = now;
  bump(node.pub);
  return node;
}

export function resume(raw: GameNode, now: number): GameNode {
  const node = hydrate(raw);
  const { pub } = node;
  if (!pub.paused) return node;
  const d = Math.max(0, now - (pub.pausedAt ?? now));
  const sh = (x: number | null | undefined) => (x ? x + d : x ?? 0);
  pub.lockUntil = sh(pub.lockUntil);
  pub.introUntil = sh(pub.introUntil);
  pub.previewUntil = sh(pub.previewUntil);
  if (pub.turn) {
    pub.turn.startedAt = sh(pub.turn.startedAt);
    pub.turn.deadline = pub.turn.deadline ? pub.turn.deadline + d : null;
  }
  if (pub.reveal) pub.reveal.hideAt = sh(pub.reveal.hideAt);
  if (pub.rps) {
    pub.rps.openAt = sh(pub.rps.openAt);
    pub.rps.deadline = sh(pub.rps.deadline);
  }
  pub.paused = false;
  pub.pausedAt = null;
  bump(pub);
  return node;
}

export function forceEnd(raw: GameNode, now: number): GameNode {
  const node = hydrate(raw);
  if (node.pub.phase === 'finished') return node;
  node.pub.paused = false;
  node.pub.pausedAt = null;
  finish(node, now, 'forced');
  bump(node.pub);
  return node;
}

export function computeFinal(node: GameNode, endedBy: FinalResult['endedBy']): FinalResult {
  const { pub, priv } = node;
  const uids = Object.keys(pub.players);
  const scores = uids.map((u) => ({ uid: u, score: pub.scores[u] || 0 }));
  scores.sort((a, b) => b.score - a.score || (pub.players[a.uid].number - pub.players[b.uid].number));
  const ranking = scores.map((s) => ({ ...s, rank: 1 + scores.filter((o) => o.score > s.score).length }));
  const top = scores[0]?.score ?? 0;
  const winners = top > 0 ? scores.filter((s) => s.score === top).map((s) => s.uid) : [];
  const stats: Record<string, PlayerStat> = {};
  for (const u of uids) stats[u] = priv.stats[u] || emptyStat();
  return { endedBy, ranking, winners, stats };
}

function finish(node: GameNode, at: number, endedBy: FinalResult['endedBy']) {
  const { pub } = node;
  pub.phase = 'finished';
  pub.endedAt = at;
  pub.turn = null;
  pub.preview = null;
  pub.rps = pub.rps ? { ...pub.rps } : null;
  pub.final = computeFinal(node, endedBy);
}

/** 재접속 시 UID와 정확히 일치하는 키와 값만 바꾼다. */
export function replaceUidDeep<T>(value: T, from: string, to: string): T {
  if (!from || !to || from === to) return value;
  if (typeof value === 'string') return (value === from ? to : value) as T;
  if (Array.isArray(value)) return value.map((item) => replaceUidDeep(item, from, to)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k === from ? to : k, replaceUidDeep(v, from, to)])) as T;
}
