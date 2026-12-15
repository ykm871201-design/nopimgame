// 학급 단위 멀티플레이 시뮬레이션 (Firebase 에뮬레이터 + 로컬 API)
// 사용법: npm run dev:emu  (다른 터미널)  →  npm run dev  (다른 터미널)  →  npm run load:sim
// 환경변수: BASE_URL(기본 http://localhost:5173), STUDENTS(기본 30), DIFFICULTY(기본 easy)
//
// 실제 학생 기기처럼 Firebase 클라이언트 SDK(익명 로그인 + 실시간 리스너)와 서버 API만 사용하며,
// 보안 규칙 위반 시도·동시 요청·시간 초과·일시 정지·재경기까지 확인한다.

import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  signInAnonymously,
} from 'firebase/auth';
import { connectDatabaseEmulator, get, getDatabase, goOffline, goOnline, onDisconnect, onValue, ref, serverTimestamp, set, update } from 'firebase/database';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const N = Number(process.env.STUDENTS || 30);
const DIFFICULTY = process.env.DIFFICULTY || 'easy';
const PROJECT = 'demo-honorific';
const DB_URL = `http://127.0.0.1:9000?ns=${PROJECT}-default-rtdb`;
const NAMES = '가온 나래 다온 라온 마루 바다 사랑 아라 자람 차오 하늘 해솔 별하 은솔 도담 이랑 슬기 보람 한결 누리 단비 새봄 여름 가을 겨울 하람 시온 로운 윤슬 미르 소담 다솜 온유 이든'.split(' ');

let passed = 0;
let failed = 0;
const ok = (cond, label) => {
  if (cond) {
    passed++;
    console.log(`  ✔ ${label}`);
  } else {
    failed++;
    console.log(`  ✘ ${label}`);
  }
};
const seenEvents = {}; // groupId -> Set(event type) (리스너가 본 이벤트 기록)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

function makeClient(name) {
  const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, databaseURL: DB_URL, authDomain: `${PROJECT}.firebaseapp.com` }, name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  const client = {
    name,
    app,
    auth,
    db,
    async rpc(action, payload = {}) {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch(`${BASE}/api/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, ...payload }),
      });
      const body = await res.json();
      return { status: res.status, ...body };
    },
  };
  return client;
}

async function denied(promise) {
  try {
    await promise;
    return false;
  } catch (e) {
    return /permission|PERMISSION_DENIED/i.test(String(e?.message || e));
  }
}

function waitFor(db, path, pred, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      un();
      reject(new Error(`timeout waiting ${path}`));
    }, timeout);
    const un = onValue(ref(db, path), (s) => {
      const v = s.val();
      if (pred(v)) {
        clearTimeout(t);
        un();
        resolve(v);
      }
    });
  });
}

// ───────── 학생 봇: 실제 학생처럼 기억을 이용해 카드를 고름 ─────────
function runBot(student, roomId, groupId, opts) {
  const memory = { L: {}, R: {} }; // slot -> word
  let game = null;
  let busy = false;
  let stopped = false;
  const stats = { flips: 0, rejected: 0 };
  const plainToHon = opts.pairs; // plain -> honorific

  const remember = (g) => {
    for (const side of ['L', 'R']) {
      const pk = g.turn?.[side];
      if (pk) memory[side][pk.slot] = pk.word;
      const rv = g.reveal?.[side];
      if (rv) memory[side][rv.slot] = rv.word;
      if (g.preview) g.preview[side].forEach((w, i) => (memory[side][i] = w));
    }
  };

  const act = async () => {
    if (stopped || busy || !game) return;
    const g = game;
    const me = student.auth.currentUser.uid;
    if (g.phase === 'rps' && g.rps?.players?.includes(me) && !g.rps.submitted?.[me]) {
      if (Date.now() < g.rps.openAt) {
        setTimeout(act, g.rps.openAt - Date.now() + 50 + Math.random() * 300);
        return;
      }
      busy = true;
      const choice = opts.rpsChoice?.(g.rps.round) ?? ['rock', 'paper', 'scissors'][Math.floor(Math.random() * 3)];
      await student.rpc('rps', { roomId, groupId, choice, reqId: `${me}-rps-${g.rps.round}` });
      busy = false;
      return;
    }
    if (g.phase !== 'playing' || g.paused || g.turn?.uid !== me) return;
    // 한 번은 일부러 아무것도 안 해서 시간 초과를 만든다 (그 차례 동안 계속 쉬기)
    const turnKey = `${g.round}-${g.turn.startedAt}`;
    if (opts.idleOnce && (!opts.idled || opts.idled === turnKey)) {
      opts.idled = turnKey;
      return;
    }
    const wait = Math.max(g.lockUntil, g.previewUntil) - Date.now();
    if (wait > 0) {
      setTimeout(act, wait + 30);
      return;
    }
    busy = true;
    const claimed = g.claimed || {};
    const free = (side) => Array.from({ length: g.pairCount }, (_, i) => i).filter((i) => !claimed[`${side}${i}`]);
    let side;
    let slot;
    if (!g.turn.L && !g.turn.R) {
      // 기억 속에 짝이 있으면 그 카드부터
      const known = free('L').find((i) => memory.L[i] && free('R').some((j) => memory.R[j] === plainToHon[memory.L[i]]));
      side = 'L';
      slot = known ?? free('L')[Math.floor(Math.random() * free('L').length)];
    } else if (g.turn.L && !g.turn.R) {
      const want = plainToHon[g.turn.L.word];
      const knownR = free('R').find((j) => memory.R[j] === want);
      const unknown = free('R').filter((j) => !memory.R[j]);
      side = 'R';
      slot = knownR ?? (unknown.length ? unknown[Math.floor(Math.random() * unknown.length)] : free('R')[0]);
    } else {
      busy = false;
      return;
    }
    const r = await student.rpc('flip', { roomId, groupId, side, slot, reqId: `${me}-${g.v}-${side}${slot}` });
    stats.flips++;
    if (!r.ok) stats.rejected++;
    busy = false;
  };

  const tickDriver = async () => {
    // 실제 클라이언트의 useTickDriver 와 같은 역할 (마감이 지나면 tick 요청)
    while (!stopped) {
      await sleep(400);
      const g = game;
      if (!g || g.paused || g.phase === 'finished') continue;
      const dl = g.phase === 'rps' ? g.rps?.deadline : g.turn?.deadline;
      if (dl && Date.now() > dl + 300 + Math.random() * 800) {
        await student.rpc('tick', { roomId, groupId, v: g.v });
      }
    }
  };

  const un = onValue(ref(student.db, `games/${roomId}/${groupId}/pub`), (s) => {
    game = s.val();
    if (!game) return;
    if (game.event?.type) (seenEvents[groupId] ||= new Set()).add(game.event.type);
    remember(game);
    setTimeout(act, 20 + Math.random() * 120);
  });
  tickDriver();
  return {
    stats,
    get game() {
      return game;
    },
    stop() {
      stopped = true;
      un();
    },
  };
}

async function main() {
  const t0 = Date.now();
  log(`\n▶ 높임말 기억 탐험대 학급 시뮬레이션: 학생 ${N}명, 난이도 ${DIFFICULTY}, 서버 ${BASE}\n`);

  // 1. 교사
  log('1) 선생님 로그인 · 방 만들기');
  const teacher = makeClient('teacher');
  await setPersistence(teacher.auth, inMemoryPersistence);
  await createUserWithEmailAndPassword(teacher.auth, `teacher${Date.now()}@example.com`, 'password123');
  await teacher.auth.currentUser.getIdToken(true);
  const created = await teacher.rpc('createRoom', { title: '시뮬레이션 3학년 1반' });
  ok(created.ok && /^\d{6}$/.test(created.code), `방 생성 (코드 ${created.code})`);
  const { roomId, code } = created;

  // 2. 학생 30명 동시 접속
  log(`2) 학생 ${N}명 동시 참여`);
  const students = [];
  for (let i = 0; i < N; i++) students.push(makeClient(`s${i}`));
  await Promise.all(students.map((s) => setPersistence(s.auth, inMemoryPersistence).then(() => signInAnonymously(s.auth))));
  const joins = await Promise.all(students.map((s, i) => s.rpc('join', { code, number: i + 1, name: NAMES[i % NAMES.length] })));
  ok(joins.every((j) => j.ok && j.status === 'active'), `${N}명 모두 참여 성공`);
  await Promise.all(students.map((s) => set(ref(s.db, `presence/${roomId}/${s.auth.currentUser.uid}`), { online: true, lastSeen: Date.now() })));
  const presence = (await get(ref(teacher.db, `presence/${roomId}`))).val();
  ok(Object.values(presence).filter((p) => p.online).length === N, `교사 화면 접속 인원 ${N}명`);

  // 3. 같은 번호 중복 접속
  log('3) 같은 번호 중복 접속 → 교사 승인');
  const dup = makeClient('dup');
  await setPersistence(dup.auth, inMemoryPersistence);
  await signInAnonymously(dup.auth);
  const dj = await dup.rpc('join', { code, number: 5, name: NAMES[4] });
  ok(dj.ok && dj.status === 'pending', '5번 중복 접속은 대기 상태');
  const bad = await dup.rpc('join', { code: '000000', number: 1, name: '가' });
  ok(!bad.ok && bad.status === 404, '잘못된 참여 코드 거부');
  const approve = await teacher.rpc('resolveDuplicate', { roomId, uid: dup.auth.currentUser.uid, decision: 'approve' });
  ok(approve.ok, '교사가 재접속 승인');
  const old5 = (await get(ref(teacher.db, `members/${roomId}/${students[4].auth.currentUser.uid}`))).val();
  const new5 = (await get(ref(teacher.db, `members/${roomId}/${dup.auth.currentUser.uid}`))).val();
  ok(!old5 && new5?.status === 'active' && new5.number === 5, '기존 기기 기록이 새 기기로 옮겨짐');
  goOffline(students[4].db);
  students[4] = dup;
  await set(ref(dup.db, `presence/${roomId}/${dup.auth.currentUser.uid}`), { online: true, lastSeen: Date.now() });

  // 4. 교사 설정 + 무작위 모둠 편성 (교사 클라이언트가 직접 DB에 쓰고 규칙이 허용해야 함)
  log('4) 설정 · 무작위 모둠 편성');
  await update(ref(teacher.db, `rooms/${roomId}/settings`), {
    difficulty: DIFFICULTY,
    timeLimitOn: true,
    turnSeconds: 10,
    orderMode: 'rps',
    previewOn: false,
  });
  const uids = students.map((s) => s.auth.currentUser.uid);
  const size = 4;
  const count = Math.ceil(uids.length / size);
  const shuffled = uids.slice().sort(() => Math.random() - 0.5);
  const upd = { [`groups/${roomId}`]: {} };
  for (let g = 0; g < count; g++) upd[`groups/${roomId}`][`g${g + 1}`] = { name: `${g + 1}모둠`, order: g + 1 };
  shuffled.forEach((u, i) => (upd[`members/${roomId}/${u}/groupId`] = `g${(i % count) + 1}`));
  await update(ref(teacher.db), upd);
  await update(ref(teacher.db, `rooms/${roomId}`), { groupsLocked: true });
  const members = (await get(ref(teacher.db, `members/${roomId}`))).val();
  const sizes = {};
  for (const m of Object.values(members)) sizes[m.groupId] = (sizes[m.groupId] || 0) + 1;
  ok(Object.keys(sizes).length === count && Math.max(...Object.values(sizes)) - Math.min(...Object.values(sizes)) <= 1, `${count}개 모둠 균등 편성 (${Object.values(sizes).join(',')})`);

  // 5. 보안 규칙 확인
  log('5) 보안 규칙');
  const s0 = students[0];
  const s0uid = s0.auth.currentUser.uid;
  ok(await denied(set(ref(s0.db, `rooms/${roomId}/status`), 'results')), '학생은 방 상태를 바꿀 수 없음');
  ok(await denied(set(ref(s0.db, `rooms/${roomId}/settings/difficulty`), 'easy')), '학생은 설정을 바꿀 수 없음');
  ok(await denied(set(ref(s0.db, `members/${roomId}/${s0uid}/groupId`), 'g2')), '학생은 자기 모둠을 직접 바꿀 수 없음');
  ok(await denied(set(ref(s0.db, `members/${roomId}/${uids[1]}/ready`), true)), '학생은 다른 학생의 준비 상태를 바꿀 수 없음');
  ok(!(await denied(set(ref(s0.db, `members/${roomId}/${s0uid}/ready`), true))), '학생은 자기 준비 상태는 바꿀 수 있음');
  ok(await denied(get(ref(s0.db, `results/${roomId}`))), '학생은 학급 결과를 볼 수 없음');
  ok(await denied(get(ref(s0.db, `roomCodes`))), '참여 코드 목록 비공개');
  const st = await s0.rpc('startGames', { roomId });
  ok(!st.ok && st.status === 403, '학생은 교사 API(게임 시작)를 쓸 수 없음');

  // 6. 게임 시작
  log('6) 교사가 전체 게임 시작');
  const start = await teacher.rpc('startGames', { roomId });
  ok(start.ok && start.groups === count && start.players === N, `모둠 ${start.groups}개, ${start.players}명 게임 생성`);
  const groupOf = (uid) => members[uid].groupId;
  const myG = groupOf(s0uid);
  const otherG = Object.keys(sizes).find((g) => g !== myG);
  ok(await denied(get(ref(s0.db, `games/${roomId}/${otherG}/pub`))), '다른 모둠의 게임은 볼 수 없음');
  ok(await denied(get(ref(s0.db, `games/${roomId}/${myG}/priv`))), '정답(서버 전용) 데이터는 볼 수 없음');
  ok(await denied(get(ref(s0.db, `games/${roomId}/${myG}`))), '게임 노드 전체 읽기 불가');
  ok(!(await denied(get(ref(s0.db, `games/${roomId}/${myG}/pub`)))), '내 모둠 공개 상태는 볼 수 있음');
  ok(await denied(set(ref(s0.db, `games/${roomId}/${myG}/pub/scores/${s0uid}`), 99)), '학생은 점수를 직접 바꿀 수 없음');
  ok(await denied(set(ref(s0.db, `games/${roomId}/${myG}/pub/turn/uid`), s0uid)), '학생은 차례를 직접 바꿀 수 없음');
  const pubKeys = JSON.stringify((await get(ref(s0.db, `games/${roomId}/${myG}/pub`))).val());
  const words = (await get(ref(s0.db, `roomWords/${roomId}`))).val();
  const leaks = Object.values(words).filter((w) => pubKeys.includes(`"${w.honorific}"`));
  ok(leaks.length === 0, '뒤집히지 않은 카드의 낱말이 공개 상태에 없음');
  const pairs = Object.fromEntries(Object.values(words).map((w) => [w.plain, w.honorific]));

  // 7. 모둠별 봇 실행 (1모둠: 첫 판 모두 바위 → 비김 처리 확인 / 2모둠: 한 번 시간 초과)
  log('7) 가위바위보 → 카드 기억 놀이 진행 (실시간)');
  const groupIds = Object.keys(sizes).sort();
  const bots = [];
  for (const s of students) {
    const uid = s.auth.currentUser.uid;
    const gid = groupOf(uid);
    bots.push({
      gid,
      uid,
      s,
      bot: runBot(s, roomId, gid, {
        pairs,
        rpsChoice: (round) => gid === groupIds[0] && round === 1 ? 'rock'
          : uid === uids.find((u) => groupOf(u) === gid) ? 'rock' : 'scissors',
        idleOnce: gid === groupIds[1] && uid === uids.find((u) => groupOf(u) === groupIds[1]),
      }),
    });
  }

  // 가위바위보 동점 처리 확인
  const g1 = await waitFor(teacher.db, `games/${roomId}/${groupIds[0]}/pub`, (g) => g?.rps?.last || g?.phase === 'playing', 30000);
  ok(g1.rps?.last?.outcome === 'draw' && g1.rps.round >= 2, '1모둠: 모두 바위 → 비김 → 다시 가위바위보');

  // 모든 모둠이 순서를 정할 때까지
  for (const gid of groupIds) await waitFor(teacher.db, `games/${roomId}/${gid}/pub`, (g) => g && g.phase !== 'rps', 60000);
  ok(true, '모든 모둠 순서 결정 완료 → 카드 놀이 시작');
  const anyG = (await get(ref(teacher.db, `games/${roomId}/${groupIds[2]}/pub`))).val();
  ok(anyG.order.length === sizes[groupIds[2]] && new Set(anyG.order).size === anyG.order.length, '차례 순서에 모둠원 모두 한 번씩');

  // 다른 학생 차례에 카드 선택 시도
  const gT = groupIds[2];
  const cur = await waitFor(teacher.db, `games/${roomId}/${gT}/pub`, (g) => g?.phase === 'playing' && Date.now() > g.lockUntil);
  const notMe = bots.find((b) => b.gid === gT && b.uid !== cur.turn.uid);
  const wrongTurn = await notMe.s.rpc('flip', { roomId, groupId: gT, side: 'L', slot: 0, reqId: 'x1' });
  ok(!wrongTurn.ok && wrongTurn.code === 'not_your_turn', '다른 학생 차례에 카드 선택 → 거부');

  // 동시 터치: 현재 차례 학생이 파란 카드 두 장을 동시에 누름 (해당 모둠 봇을 잠시 멈추고 실험)
  const gC = groupIds[3] ?? groupIds[2];
  const gBots = bots.filter((b) => b.gid === gC);
  gBots.forEach((b) => b.bot.stop());
  let curC;
  for (let k = 0; k < 20; k++) {
    curC = (await get(ref(teacher.db, `games/${roomId}/${gC}/pub`))).val();
    if (curC.phase !== 'playing') break;
    const wait = curC.lockUntil - Date.now();
    if (wait > 0) await sleep(wait + 50);
    curC = (await get(ref(teacher.db, `games/${roomId}/${gC}/pub`))).val();
    if (!curC.turn?.L && !curC.turn?.R) break;
    const tb = bots.find((b) => b.uid === curC.turn.uid);
    const side = curC.turn.L ? 'R' : 'L';
    const slot = Array.from({ length: curC.pairCount }, (_, i) => i).find((i) => !curC.claimed?.[`${side}${i}`]);
    await tb.s.rpc('flip', { roomId, groupId: gC, side, slot, reqId: `fill${k}` });
  }
  if (curC.phase === 'playing') {
    const turnBot = bots.find((b) => b.uid === curC.turn.uid);
    const freeL = Array.from({ length: curC.pairCount }, (_, i) => i).filter((i) => !curC.claimed?.[`L${i}`]);
    const [a, b2] = await Promise.all([
      turnBot.s.rpc('flip', { roomId, groupId: gC, side: 'L', slot: freeL[0], reqId: 'd1' }),
      turnBot.s.rpc('flip', { roomId, groupId: gC, side: 'L', slot: freeL[1] ?? freeL[0], reqId: 'd2' }),
    ]);
    ok([a, b2].filter((r) => r.ok).length === 1, `같은 색 카드 두 장 동시 선택 → 한 장만 반영 (거부 사유: ${[a, b2].find((r) => !r.ok)?.code})`);
    const again = await turnBot.s.rpc('flip', { roomId, groupId: gC, side: 'L', slot: freeL[0], reqId: a.ok ? 'd1' : 'd2' });
    ok(again.ok && again.dup, '같은 요청 ID 재전송 → 중복 처리 없이 무시');
  }
  for (const b of gBots) b.bot = runBot(b.s, roomId, gC, { pairs });

  // 시간 초과
  for (let k = 0; k < 80 && !seenEvents[groupIds[1]]?.has('timeout'); k++) await sleep(500);
  ok(seenEvents[groupIds[1]]?.has('timeout'), '2모둠: 차례 시간 초과 → 다음 학생에게 차례');
  if (!seenEvents[groupIds[1]]?.has('timeout')) {
    const g2 = (await get(ref(teacher.db, `games/${roomId}/${groupIds[1]}/pub`))).val();
    log('    [디버그] 본 이벤트:', [...(seenEvents[groupIds[1]] || [])].join(','), '단계:', g2?.phase, '제한:', g2?.timeLimit, '순서:', g2?.order?.length);
  }

  // 교사 일시 정지 / 재개
  log('8) 교사 일시 정지 · 재개');
  const live = (await get(ref(teacher.db, `games/${roomId}/${groupIds[0]}/pub`))).val();
  const p1 = await teacher.rpc('pause', { roomId });
  ok(p1.ok, '전체 일시 정지');
  const paused = (await get(ref(teacher.db, `games/${roomId}/${groupIds[0]}/pub`))).val();
  ok(paused.paused === true || paused.phase === 'finished', '게임 상태에 일시 정지 반영');
  const curP = bots.find((b) => b.uid === paused.turn?.uid);
  if (curP && paused.phase === 'playing') {
    const r = await curP.s.rpc('flip', { roomId, groupId: groupIds[0], side: paused.turn.L ? 'R' : 'L', slot: 0, reqId: 'p1' });
    ok(!r.ok && r.code === 'paused', '일시 정지 중 카드 선택 → 거부');
  }
  await sleep(3000);
  await teacher.rpc('resume', { roomId });
  const resumed = (await get(ref(teacher.db, `games/${roomId}/${groupIds[0]}/pub`))).val();
  if (live.turn?.deadline && resumed.turn?.uid === live.turn.uid && resumed.phase === 'playing')
    ok(resumed.turn.deadline - live.turn.deadline >= 2800, `재개 후 제한 시간이 멈춘 시간만큼 늘어남 (+${resumed.turn.deadline - live.turn.deadline}ms)`);
  ok(!resumed.paused, '전체 재개');

  // 9. 끝날 때까지
  log('9) 모둠별 게임 종료 대기');
  const finishTimes = {};
  await Promise.all(
    groupIds.map((gid) =>
      waitFor(teacher.db, `games/${roomId}/${gid}/pub`, (g) => g?.phase === 'finished', 300000).then(() => (finishTimes[gid] = Date.now() - t0)),
    ),
  );
  ok(true, `모든 모둠 종료 (모둠별 종료 시각 차이: ${Object.values(finishTimes).map((t) => Math.round(t / 1000) + 's').join(', ')})`);
  for (const gid of groupIds) {
    const g = (await get(ref(teacher.db, `games/${roomId}/${gid}/pub`))).val();
    const total = Object.values(g.scores).reduce((x, y) => x + y, 0);
    const top = Math.max(...Object.values(g.scores));
    const winners = Object.keys(g.scores).filter((u) => g.scores[u] === top);
    ok(
      total === g.pairCount && g.final.winners.length === winners.length && g.final.endedBy === 'complete',
      `${g.groupName}: 점수 합 ${total}=${g.pairCount}쌍, 우승 ${winners.length}명${winners.length > 1 ? '(공동 우승)' : ''}`,
    );
  }
  const results = await waitFor(teacher.db, `results/${roomId}/r1`, (r) => Object.keys(r || {}).length === groupIds.length);
  ok(results && Object.keys(results).length === groupIds.length, '교사 결과(results)에 모든 모둠 기록');
  const totalFlips = bots.reduce((a, b) => a + b.bot.stats.flips, 0);
  log(`  · 카드 선택 요청 ${totalFlips}회, 거부 ${bots.reduce((a, b) => a + b.bot.stats.rejected, 0)}회`);

  // 10. 재경기
  log('10) 같은 모둠으로 다시 하기');
  bots.forEach((b) => b.bot.stop());
  const replay = { roomId, expectedRound: 1, reqId: 'rematch-2' };
  const re = await teacher.rpc('rematch', replay);
  const retried = await teacher.rpc('rematch', replay);
  ok(retried.ok && retried.round === 2, '재경기 응답 유실 후 재시도해도 같은 판 유지');
  ok(re.ok && re.round === 2 && re.groups === groupIds.length, '2번째 판 생성 (같은 모둠)');
  const g2new = (await get(ref(teacher.db, `games/${roomId}/${groupIds[0]}/pub`))).val();
  ok(g2new.round === 2 && g2new.phase === 'rps' && Object.values(g2new.scores).every((x) => x === 0), '새 판은 0점에서 시작');
  // 인터넷 연결 일시 중단: 제한 시간 없는 판에서 현재 차례 학생의 연결이 끊김
  log('11) 인터넷 연결 끊김 · 재접속');
  await update(ref(teacher.db, `rooms/${roomId}/settings`), { timeLimitOn: false, orderMode: 'random' });
  const re3 = await teacher.rpc('rematch', { roomId });
  ok(re3.ok && re3.round === 3, '3번째 판 (제한 시간 없음, 무작위 순서)');
  const gid0 = groupIds[0];
  const g3 = await waitFor(teacher.db, `games/${roomId}/${gid0}/pub`, (g) => g?.round === 3 && g.phase === 'playing');
  ok(g3.turn.deadline == null, '제한 시간 끄면 마감 시각 없음');
  const offStudent = students.find((s) => s.auth.currentUser.uid === g3.turn.uid);
  const offUid = offStudent.auth.currentUser.uid;
  const pRef = ref(offStudent.db, `presence/${roomId}/${offUid}`);
  await onDisconnect(pRef).set({ online: false, lastSeen: serverTimestamp() });
  goOffline(offStudent.db); // 와이파이가 끊긴 것과 같음 → Firebase 서버가 onDisconnect 로 오프라인 기록
  const pres = await waitFor(teacher.db, `presence/${roomId}/${offUid}`, (p) => p && p.online === false, 15000);
  ok(pres.online === false, '연결이 끊기면 교사 화면에 접속 끊김 표시');
  const friend = students.find((s) => s !== offStudent && groupOf(s.auth.currentUser.uid) === gid0);
  const early = await friend.rpc('tick', { roomId, groupId: gid0, v: g3.v, offlineUid: offUid });
  ok(early.ok && early.stale, '끊긴 직후에는 차례를 넘기지 않음 (20초 유예)');
  await sleep(21000);
  const cur3 = (await get(ref(teacher.db, `games/${roomId}/${gid0}/pub`))).val();
  const skip = await friend.rpc('tick', { roomId, groupId: gid0, v: cur3.v, offlineUid: offUid });
  const after = (await get(ref(teacher.db, `games/${roomId}/${gid0}/pub`))).val();
  ok(skip.ok && after.turn.uid !== offUid && after.event?.type === 'offline-skip', '20초 넘게 끊기면 다음 학생에게 차례가 넘어감');
  goOnline(offStudent.db);
  await set(pRef, { online: true, lastSeen: Date.now() });
  const back = (await get(ref(offStudent.db, `games/${roomId}/${gid0}/pub`))).val();
  ok(back && back.v === after.v && back.players[offUid], '재접속하면 같은 게임 상태를 그대로 다시 받음');

  const op = { roomId, groupId: gid0, reqId: 'skip-once', instance: after.instance, expectedV: after.v };
  const once = await teacher.rpc('skipTurn', op);
  const twice = await teacher.rpc('skipTurn', op);
  ok(once.ok && twice.ok && once.v === after.v + 1 && twice.v === once.v, '동일한 차례 넘기기는 한 번만 반영');
  const end = await teacher.rpc('endAll', { roomId });
  ok(end.ok, '전체 강제 종료');
  const r3 = (await get(ref(teacher.db, `results/${roomId}/r3`))).val();
  ok(r3 && Object.values(r3).every((g) => g.endedBy === 'forced'), '강제 종료 결과 기록');

  // 11. 정리
  log('12) 수업 종료 후 방 삭제');
  const del = await teacher.rpc('deleteRoom', { roomId });
  ok(del.ok, '방 삭제');
  const gone = await get(ref(teacher.db, `rooms/${roomId}`)).then((x) => x.val(), () => null);
  const tr = (await get(ref(teacher.db, `teacherRooms/${teacher.auth.currentUser.uid}/${roomId}`))).val();
  ok(!gone && !tr, '방·학생 데이터 삭제 확인');

  log(`\n결과: 통과 ${passed}, 실패 ${failed} (${Math.round((Date.now() - t0) / 1000)}초)\n`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
