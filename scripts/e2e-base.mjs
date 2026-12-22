// 브라우저 E2E: '낱말의 기본형' 메모리 게임을 선생님 1명 + 학생 3명이 끝까지 진행
// 사용법: (에뮬레이터 + npm run dev 실행 중) node scripts/e2e-base.mjs
// SHOTS=폴더 를 주면 단계별 화면을 PNG로 저장
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const DB = 'http://127.0.0.1:9000';
const SHOTS = process.env.SHOTS || '';
const SCALE = Number(process.env.SCALE || 1);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = 0;
const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${String(++step).padStart(2, '0')}-${name}.png` });
};
let passed = 0;
let failed = 0;
const ok = (c, l) => {
  c ? passed++ : failed++;
  console.log(`  ${c ? '✔' : '✘'} ${l}`);
};

const STUDENTS = [
  { n: 1, name: '김가온', viewport: { width: 1280, height: 800 } },
  { n: 2, name: '이나래', viewport: { width: 820, height: 1180 } },
  { n: 3, name: '박다온', viewport: { width: 390, height: 844 } },
];
const errors = [];

/** 에뮬레이터 관리자 권한으로 서버 전용 정답을 읽는다. (실제 서비스에서는 불가능) */
const admin = async (path) =>
  (await fetch(`${DB}/${path}.json?ns=demo-honorific-default-rtdb`, { headers: { Authorization: 'Bearer owner' } })).json();

async function main() {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, env: { ...process.env, LC_ALL: 'C.UTF-8', LANG: 'ko_KR.UTF-8' } });
  const newPage = async (viewport) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: SCALE, hasTouch: viewport.width < 1300 });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && !/permission_denied|Failed to load resource/i.test(m.text()) && errors.push(m.text()));
    return page;
  };

  console.log('\n▶ 기본형 메모리 게임 E2E\n');
  const T = await newPage({ width: 1366, height: 900 });
  await T.goto(`${BASE}/teacher`);
  await T.getByText('이메일로 가입하기').click();
  await T.getByPlaceholder('이름 (예: 김하늘 선생님)').fill('김하늘 선생님');
  await T.getByPlaceholder('이메일').fill(`base${Date.now()}@example.com`);
  await T.getByPlaceholder('비밀번호 (6자 이상)').fill('password123');
  await T.getByRole('button', { name: '가입하고 시작하기' }).click();

  // 낱말 관리: 기본형 낱말 추가
  await T.getByRole('button', { name: '낱말 관리' }).click();
  await T.getByRole('button', { name: '낱말의 기본형' }).click();
  await T.getByText('기본 낱말 80쌍').waitFor();
  await T.getByRole('button', { name: '낱말 추가' }).click();
  await T.getByPlaceholder('예) 막다').fill('꺾다');
  await T.getByPlaceholder('예) 막고, 막으니').fill('꺾고');
  await T.getByRole('button', { name: '저장' }).click();
  await T.getByText('활용형을 2~6개 입력해 주세요.').waitFor();
  await T.getByPlaceholder('예) 막고, 막으니').fill('꺾고, 꺾으니, 꺾어서');
  await shot(T, 'words-add');
  await T.getByRole('button', { name: '저장' }).click();
  await T.getByText('직접 고친 낱말 81쌍').waitFor();
  ok(await T.getByText('꺾고 · 꺾으니 · 꺾어서').isVisible(), '기본형 낱말 추가 (데이터베이스 규칙 통과)');
  await T.getByRole('button', { name: '높임말' }).click();
  await T.getByText('기본 낱말 16쌍').waitFor();
  ok(true, '높임말 낱말 목록은 그대로');
  await T.getByText('선생님 화면').click();

  // 방 만들기
  await T.getByRole('radio', { name: /낱말의 기본형/ }).click();
  await shot(T, 'teacher-home');
  await T.getByRole('button', { name: '방 만들기' }).click();
  await T.waitForURL(/teacher\/room\//);
  const roomId = T.url().split('/').pop();
  const code = (await T.locator('text=참여 코드').first().locator('xpath=following-sibling::div').textContent()).trim();
  await T.getByRole('button', { name: '게임 설정' }).click();
  await T.getByRole('button', { name: /쉬움/ }).click();
  await T.getByRole('button', { name: '무작위', exact: true }).click();
  await T.getByText('81쌍 선택').waitFor();
  await sleep(300);
  await shot(T, 'teacher-settings');
  await T.getByRole('button', { name: '대기방 · 모둠 편성' }).click();

  const S = [];
  for (const st of STUDENTS) {
    const page = await newPage(st.viewport);
    await page.goto(`${BASE}/j/${code}`);
    await page.getByPlaceholder('예) 7').fill(String(st.n));
    await page.getByPlaceholder('이름').fill(st.name);
    await page.getByRole('button', { name: '참여하기' }).click();
    await page.getByText('기본형이 같은 두 장을 찾고').waitFor();
    S.push({ ...st, page });
  }
  await shot(S[0].page, 'student-lobby');
  ok(true, '학생 대기 화면에 기본형 놀이 방법 안내');
  await T.getByText(`/ 참여 ${S.length}`).waitFor();
  await T.getByRole('button', { name: /무작위 편성/ }).click();
  await S[0].page.getByText(/모둠 친구들/).waitFor();
  await T.getByRole('button', { name: '게임 시작' }).click();
  await T.getByRole('button', { name: /^(시작|그래도 시작)$/ }).click();
  await S[0].page.getByText('이 순서대로 카드를 골라요').waitFor();

  // 놀이: 정답을 아는 상태로 틀린 짝 → 틀린 기본형 → 모두 맞히기
  const gid = Object.keys(await admin(`rooms/${roomId}/gameIds`))[0];
  const { L, words } = await admin(`games/${roomId}/${gid}/priv`);
  ok(L.length === 12, '카드 12장이 한 더미로 섞임');
  const turn = async () => {
    for (let i = 0; i < 80; i++) {
      const pub = await admin(`games/${roomId}/${gid}/pub`);
      if (pub.phase === 'finished') return { pub };
      const who = S.find((s) => s.name === pub.players[pub.turn.uid].name);
      if (Date.now() >= pub.lockUntil && !pub.turn.L) return { pub, who, free: L.map((_, s) => s).filter((s) => !pub.claimed?.[`L${s}`]) };
      await sleep(150);
    }
    throw new Error('차례가 오지 않음');
  };
  const cardAt = (page, slot) => page.locator('.single .deck .grid > div').nth(slot).locator('button');
  const two = async (page, a, b) => {
    await cardAt(page, a).click();
    await page.getByText('기본형이 같은 카드를 찾아봐!').waitFor();
    await cardAt(page, b).click();
  };
  const mate = (a) => L.findIndex((id, i) => i !== a && id === L[a]);

  let t = await turn();
  await sleep(300);
  for (const s of S) await shot(s.page, `board-${s.viewport.width}`);
  const watcher = S.find((s) => s !== t.who);
  ok(await cardAt(watcher.page, 0).isDisabled(), '친구 차례에는 카드 선택 비활성화');
  await two(t.who.page, 0, L.findIndex((id) => id !== L[0]));
  await t.who.page.getByText(/기본형이 달라/).waitFor();
  await sleep(500);
  await shot(t.who.page, 'different-base');
  ok(true, '기본형이 다르면 다시 덮음');

  t = await turn();
  await two(t.who.page, 0, mate(0));
  const ask = t.who.page.getByTestId('base-ask');
  await ask.waitFor();
  const other = S.find((s) => s !== t.who);
  await other.page.getByTestId('base-ask').waitFor();
  await sleep(400);
  for (const s of S) await shot(s.page, `ask-${s.viewport.width}`);
  ok(await other.page.getByTestId('base-ask').locator('button').first().isDisabled(), '친구 화면에도 보기가 보이지만 고를 수 없음');
  const answer = words[L[0]].base;
  const options = await ask.locator('button').allTextContents();
  ok(options.length === 4 && options.includes(answer), `기본형 보기 4개: ${options.join(', ')} (정답 ${answer})`);
  await ask.getByRole('button', { name: options.find((o) => o !== answer), exact: true }).click();
  await t.who.page.getByText(/기본형이 아니야/).waitFor();
  await shot(t.who.page, 'wrong-base');
  ok((await admin(`games/${roomId}/${gid}/pub/claimed`)) === null, '기본형이 틀리면 카드를 가져가지 못함');

  let first = true;
  while ((t = await turn()).who) {
    const [a] = t.free;
    await two(t.who.page, a, mate(a));
    await t.who.page.getByTestId('base-ask').getByRole('button', { name: words[L[a]].base, exact: true }).click();
    if (first) {
      first = false;
      await t.who.page.getByText(/정답이야!/).waitFor();
      await sleep(250);
      await shot(t.who.page, 'correct');
      ok(true, '기본형을 맞히면 카드를 가져감');
    }
  }
  for (const s of S) await s.page.getByText(/우승/).first().waitFor();
  ok(true, '모든 학생 화면에 결과 표시');
  await sleep(500);
  await shot(S[0].page, 'result');
  await shot(S[2].page, 'result-phone');

  await S[0].page.getByRole('button', { name: '복습 퀴즈 하기' }).click();
  await S[0].page.getByText('두 낱말의 기본형은?').waitFor();
  await S[0].page.getByTestId('question').locator('.quiz-answer').first().click();
  await S[0].page.getByText(/형태가 바뀌지 않는 부분/).waitFor();
  await shot(S[0].page, 'review');
  ok(true, '기본형 복습 퀴즈');

  await T.getByRole('button', { name: '결과 발표' }).click();
  await T.getByRole('button', { name: '결과 발표' }).last().click();
  await T.getByText('학급 전체에서 헷갈린 낱말').waitFor();
  await sleep(400);
  await shot(T, 'teacher-results');
  const dl = T.waitForEvent('download');
  await T.getByRole('button', { name: 'CSV 내려받기' }).click();
  const file = await dl;
  const csv = readFileSync(await file.path(), 'utf8');
  ok(file.suggestedFilename().startsWith('기본형기억탐험대_') && csv.includes(`${answer}(`) && csv.includes('낱말의 기본형'), `CSV에 기본형 기록 (${file.suggestedFilename()})`);

  // 같은 방에서 높임말 놀이로 바꾸어 이어 하기
  await T.getByRole('button', { name: '게임 설정' }).click();
  await T.getByRole('radio', { name: /높임말/ }).click();
  await T.getByText('16쌍 선택').waitFor();
  await T.getByRole('button', { name: '실시간 관제' }).click();
  await T.getByRole('button', { name: '같은 모둠으로 다시' }).click();
  await T.getByRole('button', { name: '다시 하기' }).click();
  await S[0].page.getByText('높임의 뜻이 있는 낱말').waitFor();
  ok((await S[0].page.locator('.deck').count()) === 2, '같은 방에서 높임말 놀이로 바꾸면 두 묶음 카드로 시작');

  ok(errors.length === 0, `브라우저 오류 없음${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  console.log(`\n결과: 통과 ${passed}, 실패 ${failed}\n`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  console.error('browser errors:', errors.slice(0, 5));
  process.exit(1);
});
