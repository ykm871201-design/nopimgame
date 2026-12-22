// 클라이언트와 서버(Vercel API)가 함께 쓰는 데이터 타입과 상수

export type Difficulty = 'easy' | 'normal' | 'hard' | 'challenge';

export const DIFFICULTIES: { id: Difficulty; label: string; pairs: number; maxWordLevel: 1 | 2 | 3 }[] = [
  { id: 'easy', label: '쉬움', pairs: 6, maxWordLevel: 1 },
  { id: 'normal', label: '보통', pairs: 10, maxWordLevel: 2 },
  { id: 'hard', label: '어려움', pairs: 12, maxWordLevel: 3 },
  { id: 'challenge', label: '도전', pairs: 16, maxWordLevel: 3 },
];

export const pairsFor = (d: Difficulty) => DIFFICULTIES.find((x) => x.id === d)?.pairs ?? 10;

export type OrderMode = 'rps' | 'random';

/** honorific = 높임말 짝 찾기(두 묶음), base = 낱말의 기본형 찾기(한 더미) */
export type GameType = 'honorific' | 'base';

export interface RoomSettings {
  groupSize: number; // 모둠당 인원 2~6 (기본 4)
  groupCount: number; // 0 = 인원에 맞춰 자동
  difficulty: Difficulty;
  timeLimitOn: boolean;
  turnSeconds: number;
  previewOn: boolean;
  previewSeconds: number;
  soundOn: boolean;
  showRanking: boolean;
  orderMode: OrderMode;
  bonusTurn: boolean; // 정답을 맞히면 한 번 더
  wordIds: string[] | null; // 이번 게임에 쓸 낱말 (null = 전체)
}

export const DEFAULT_SETTINGS: RoomSettings = {
  groupSize: 4,
  groupCount: 0,
  difficulty: 'normal',
  timeLimitOn: true,
  turnSeconds: 30,
  previewOn: false,
  previewSeconds: 5,
  soundOn: true,
  showRanking: true,
  orderMode: 'rps',
  bonusTurn: false,
  wordIds: null,
};

export const LIMITS = {
  groupSize: [2, 6],
  groupCount: [0, 15],
  turnSeconds: [10, 120],
  previewSeconds: [3, 30],
  maxMembers: 60,
  nameLength: 10,
  maxNumber: 99,
} as const;

export function normalizeSettings(s: Partial<RoomSettings> | null | undefined): RoomSettings {
  const v = { ...DEFAULT_SETTINGS, ...(s || {}) };
  const clamp = (n: unknown, [lo, hi]: readonly [number, number], d: number) => {
    const x = Math.round(Number(n));
    return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
  };
  return {
    groupSize: clamp(v.groupSize, LIMITS.groupSize, 4),
    groupCount: clamp(v.groupCount, LIMITS.groupCount, 0),
    difficulty: DIFFICULTIES.some((d) => d.id === v.difficulty) ? v.difficulty : 'normal',
    timeLimitOn: !!v.timeLimitOn,
    turnSeconds: clamp(v.turnSeconds, LIMITS.turnSeconds, 30),
    previewOn: !!v.previewOn,
    previewSeconds: clamp(v.previewSeconds, LIMITS.previewSeconds, 5),
    soundOn: v.soundOn !== false,
    showRanking: v.showRanking !== false,
    orderMode: v.orderMode === 'random' ? 'random' : 'rps',
    bonusTurn: !!v.bonusTurn,
    wordIds: Array.isArray(v.wordIds) ? v.wordIds.filter((x) => typeof x === 'string') : null,
  };
}

export type RoomStatus = 'lobby' | 'playing' | 'results';
export type GroupingMode = 'random' | 'manual' | 'self';

export interface Room {
  code: string;
  title: string;
  ownerUid: string;
  ownerName: string;
  createdAt: number;
  expiresAt: number;
  status: RoomStatus;
  groupingMode: GroupingMode;
  groupsLocked: boolean;
  settings: RoomSettings;
  gameType?: GameType; // 다음에 시작할 놀이 (없으면 높임말)
  paused: boolean;
  pausedAt: number | null;
  round: number;
  operation?: { id: string; until: number };
  lastStart?: { id: string; round: number; players: number; groups: number; pairs: number; wanted: number; gameType?: GameType };
  gameIds?: Record<string, boolean> | null;
}

export interface Member {
  number: number;
  name: string;
  groupId: string | null;
  ready: boolean;
  joinedAt: number;
  status: 'active' | 'pending';
  transferring?: boolean;
  dupOf?: string | null; // 같은 번호로 이미 접속한 학생의 uid
}

export interface Group {
  name: string;
  order: number;
}

export interface Presence {
  online: boolean;
  lastSeen: number;
}

// ───────── 게임 상태 ─────────

export type Phase = 'rps' | 'playing' | 'finished';
// 높임말 놀이: L = 본래의 낱말(파랑), R = 높임의 뜻이 있는 낱말(주황)
// 기본형 놀이: 카드가 한 더미라서 카드 자리는 모두 L이고, turn/reveal의 L·R은 첫 번째·두 번째로 뒤집은 카드다.
export type Side = 'L' | 'R';
export type RpsChoice = 'rock' | 'paper' | 'scissors';

export interface Pick {
  slot: number;
  word: string;
}

export interface Turn {
  uid: string;
  startedAt: number;
  deadline: number | null;
  L?: Pick | null;
  R?: Pick | null;
  ask?: BaseAsk | null;
}

/** 기본형 놀이: 짝을 찾은 학생이 기본형을 고르는 단계 */
export interface BaseAsk {
  options: string[];
  changed: boolean; // 걷고·걸어서처럼 모양이 바뀌는 낱말인지 (힌트를 고르는 데 씀)
  openAt: number; // 카드가 뒤집힌 뒤 보기를 보여 주는 시각
}

export interface Reveal {
  id: number;
  by: string;
  L: Pick;
  R: Pick;
  ok: boolean;
  hideAt: number;
  choice?: string; // 기본형 놀이에서 고른 기본형 (짝이 아니었으면 없음)
}

export interface Claim {
  by: string;
  word: string;
  pairId: string;
  at: number;
}

export interface RpsState {
  round: number;
  players: string[];
  submitted: Record<string, boolean>;
  openAt: number; // 이 시각까지 직전 결과를 보여 줌
  deadline: number;
  last?: {
    choices: Record<string, RpsChoice>;
    winners: string[];
    outcome: 'draw' | 'narrow' | 'decided';
    auto: Record<string, boolean>;
  } | null;
}

export interface GameEvent {
  id: number;
  type: 'timeout' | 'skip' | 'offline-skip' | 'removed' | 'reset' | 'start';
  uid?: string;
  at: number;
}

export interface PlayerStat {
  tries: number;
  correct: number;
  missed: Record<string, number>; // pairId -> 헷갈린 횟수
}

export interface FinalResult {
  endedBy: 'complete' | 'forced';
  ranking: { uid: string; score: number; rank: number }[];
  winners: string[];
  stats: Record<string, PlayerStat>;
}

export interface GamePub {
  gameType: GameType;
  instance?: string;
  v: number;
  round: number;
  groupName: string;
  phase: Phase;
  pairCount: number;
  players: Record<string, { name: string; number: number }>;
  order: string[];
  removed?: Record<string, boolean> | null;
  turn: Turn | null;
  lockUntil: number;
  reveal: Reveal | null;
  claimed: Record<string, Claim> | null; // key: "L3" / "R0"
  scores: Record<string, number>;
  rps: RpsState | null;
  introUntil: number; // 순서 발표 화면을 보여 주는 시각
  previewMs: number;
  previewUntil: number;
  preview: { L: string[]; R: string[] } | null;
  paused: boolean;
  pausedAt: number | null;
  timeLimit: number | null; // 초
  bonusTurn: boolean;
  startedAt: number;
  endedAt: number | null;
  event: GameEvent | null;
  final: FinalResult | null;
}

export interface GamePriv {
  resetId?: string;
  L: string[]; // slot -> pairId (기본형 놀이는 모든 카드가 여기에 있고 R은 비어 있다)
  R: string[];
  faces?: string[]; // 기본형 놀이: slot -> 카드에 적힌 활용형
  words: Record<string, { plain: string; honorific: string; base?: string; options?: string[] }>;
  rpsChoices: Record<string, RpsChoice> | null;
  stats: Record<string, PlayerStat>;
  reqs: Record<string, string> | null; // uid -> 마지막으로 처리한 요청 ID
}

export interface GameNode {
  pub: GamePub;
  priv: GamePriv;
}

export interface RoomWord {
  plain: string; // 기본형 놀이에서는 첫 번째 활용형
  honorific: string; // 기본형 놀이에서는 두 번째 활용형
  example: string;
  base?: string; // 기본형 놀이에만 있음
}

export interface GroupResult {
  gameType?: GameType;
  round: number;
  groupName: string;
  endedAt: number;
  endedBy: 'complete' | 'forced';
  players: Record<
    string,
    {
      name: string;
      number: number;
      score: number;
      rank: number;
      tries: number;
      correct: number;
      found: string[];
      missed: Record<string, number>;
    }
  >;
}

// 시간 관련 상수 (ms)
export const TIMING = {
  matchShowMs: 1500,
  missShowMs: 2000,
  rpsSeconds: 10,
  rpsResultMs: 2600,
  orderAnnounceMs: 3200,
  timeoutPauseMs: 900,
  offlineSkipMs: 20000,
  lockToleranceMs: 150,
  askDelayMs: 900, // 두 번째 카드를 본 뒤 기본형 보기를 여는 시간
  askMinMs: 15000, // 기본형을 고를 시간은 적어도 이만큼 준다
};

export const slotKey = (side: Side, slot: number) => `${side}${slot}`;
