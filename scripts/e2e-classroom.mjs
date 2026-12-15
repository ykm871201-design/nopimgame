// 브라우저 E2E: 선생님 1명 + 학생 여러 명이 실제 화면으로 접속해 한 판을 끝까지 진행
// 사용법: (에뮬레이터 + npm run dev 실행 중) node scripts/e2e-classroom.mjs
// SHOTS=폴더 를 주면 단계별 화면을 PNG로 저장
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const SHOTS = process.env.SHOTS || '';
const SCALE = Number(process.env.SCALE || 1);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = 0;
const shot = async (page, name) => {
  if (!SHOTS) return;
  step++;
  await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, '0')}-${name}.png` });
};
let passed = 0;
let failed = 0;
const ok = (c, l) => {
  c ? passed++ : failed++;
  console.log(`  ${c ? '✔' : '✘'} ${l}`);
};

const STUDENTS = [
  { n: 1, name: '김가온', viewport: { width: 1280, height: 800 } }, // 갤럭시탭 가로
  { n: 2, name: '이나래', viewport: { width: 1180, height: 820 } }, // 아이패드 가로
  { n: 3, name: '박다온', viewport: { width: 820, height: 1180 } }, // 아이패드 세로
  { n: 4, name: '최라온', viewport: { width: 1024, height: 768 } },
  { n: 5, name: '정마루', viewport: { width: 390, height: 844 } }, // 스마트폰
];

const errors = [];
async function main() {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, env: { ...process.env, LC_ALL: 'C.UTF-8', LANG: 'ko_KR.UTF-8' } });
  const newPage = async (viewport) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: SCALE, hasTouch: viewport.width < 1300 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && !/permission_denied|PERMISSION_DENIED|Failed to load resource/.test(m.text()) && errors.push(`${m.text()} (${m.location().url}:${m.location().lineNumber})`));
    return page;
  };

  console.log('\n▶ 브라우저 E2E\n');
  // 선생님
  const T = await newPage({ width: 1366, height: 900 });
  await T.goto(BASE);
  await T.evaluate(() => document.fonts.ready);
  await shot(T, 'home');
  const mobile = await newPage({ width: 390, height: 844 });
  await mobile.goto(BASE);
  await shot(mobile, 'home-mobile');
  await mobile.close();
  await T.goto(`${BASE}/teacher`);
  await T.getByText('이메일로 가입하기').click();
  await T.getByPlaceholder('이름 (예: 김하늘 선생님)').fill('김하늘 선생님');
  await T.getByPlaceholder('이메일').fill(`e2e${Date.now()}@example.com`);
  await T.getByPlaceholder('비밀번호 (6자 이상)').fill('password123');
  await T.getByRole('button', { name: '가입하고 시작하기' }).click();
  await T.getByPlaceholder('방 이름 (예: 3학년 2반 국어)').fill('3학년 2반 국어');
  await T.getByRole('button', { name: '방 만들기' }).click();
  await T.waitForURL(/teacher\/room\//);
  const code = (await T.locator('text=참여 코드').first().locator('xpath=following-sibling::div').textContent()).trim();
  ok(/^\d{6}$/.test(code), `교사 방 생성, 참여 코드 ${code}`);

  // 설정: 쉬움, 제한 시간 20초
  await T.getByRole('button', { name: '게임 설정' }).click();
  await T.getByRole('button', { name: /쉬움/ }).click();
  await shot(T, 'teacher-settings');
  const words = T.locator('button').filter({hasText: '→'});
  for (const button of await words.all()) await button.click();
  await T.getByText(/0쌍 선택/).waitFor();
  await T.getByRole('button', { name: '대기방 · 모둠 편성' }).click();
  ok(await T.getByRole('button', { name: '게임 시작' }).isDisabled(), '마지막 낱말을 해제하면 시작 불가');
  await T.getByRole('button', { name: '게임 설정' }).click();
  await T.getByRole('button', { name: '모두 선택' }).click();
  await T.getByRole('button', { name: '대기방 · 모둠 편성' }).click();

  // 학생 접속 (QR코드 URL 과 같은 /j/코드 주소)
  const S = [];
  for (const st of STUDENTS) {
    const p = await newPage(st.viewport);
    await p.goto(`${BASE}/j/${code}`);
    await p.getByPlaceholder('예) 7').fill(String(st.n));
    await p.getByPlaceholder('이름').fill(st.name);
    if (st.n === 1) await shot(p, 'student-join');
    await p.getByRole('button', { name: '참여하기' }).click();
    await p.waitForURL(/\/room\//);
    await p.getByText('선생님이 게임을 시작하면').waitFor();
    S.push({ ...st, page: p });
  }
  ok(true, `학생 ${S.length}명 접속 (태블릿 가로/세로, 스마트폰)`);
  await T.getByText(`/ 참여 ${S.length}`).waitFor();
  ok(true, '교사 화면 접속 인원 실시간 반영');
  await S[0].page.getByRole('button', { name: '준비 완료 누르기' }).click();
  await S[0].page.getByText('준비 완료!').waitFor();

  // 무작위 편성: 모둠당 3명 → 2모둠(3,2)
  await T.locator('text=모둠당').locator('xpath=..').getByRole('button', { name: '−' }).click();
  await T.getByRole('button', { name: /무작위 편성/ }).click();
  await T.getByText('2모둠').first().waitFor();
  await sleep(500);
  await shot(T, 'teacher-lobby');
  await S[0].page.getByText(/모둠 친구들/).waitFor();
  await shot(S[0].page, 'student-lobby');
  ok(true, '무작위 편성 결과가 학생 화면에 실시간 표시');

  // 게임 시작
  await T.getByRole('button', { name: '게임 시작' }).click();
  await T.getByRole('button', { name: /^(시작|그래도 시작)$/ }).click();
  await T.getByText('실시간 관제').first().waitFor();
  for (const s of S) await s.page.getByText('가위바위보로 순서를 정해요').waitFor({ timeout: 15000 });
  ok(true, '교사 게임 시작 → 모든 학생 화면이 가위바위보로 전환');
  await sleep(1400);
  await shot(S[0].page, 'student-rps');
  const choices = ['가위', '바위', '보'];
  for (const [i, s] of S.entries()) await s.page.getByRole('button', { name: choices[i % 3], exact: true }).click().catch(() => {});

  // 카드 놀이: 차례가 오면 빈 카드 클릭
  const deadline = Date.now() + 240000;
  let shotBoard = false;
  let shotReveal = false;
  let refreshed = false;
  let paused = false;
  while (Date.now() < deadline) {
    let allDone = true;
    for (const s of S) {
      const p = s.page;
      // 가위바위보 재대결
      const rpsBtn = p.getByRole('button', { name: choices[Math.floor(Math.random() * 3)], exact: true });
      if (await rpsBtn.isEnabled({ timeout: 50 }).catch(() => false)) {
        await rpsBtn.click().catch(() => {});
      }
      if (await p.getByText(/놀이가 끝났어요|우승/).first().isVisible().catch(() => false)) continue;
      allDone = false;
      const mine = await p.getByText('내 차례야!').isVisible().catch(() => false);
      if (!mine) continue;
      if (!shotBoard) {
        shotBoard = true;
        await shot(S[4].page, 'board-mobile');
        await shot(S[0].page, 'board-tablet');
        await shot(p, `student-myturn-${s.viewport.width}x${s.viewport.height}`);
        let other = null;
        for (const x of S) if (x !== s && (await x.page.getByText('친구의 차례야!').isVisible().catch(() => false))) other = x;
        if (other) {
          await shot(other.page, `student-friendturn-${other.viewport.width}x${other.viewport.height}`);
          // 다른 학생이 카드를 눌러도 반응 없음
          const disabled = await other.page.locator('button[aria-label="본래의 낱말 카드"]').first().isDisabled({ timeout: 5000 });
          ok(disabled, '친구 차례에는 카드 선택 비활성화');
        }
      }
      for (const label of ['본래의 낱말 카드', '높임의 뜻이 있는 낱말 카드']) {
        const cards = await p.locator(`button[aria-label="${label}"]:not([disabled])`).all();
        if (cards.length) {
          await cards[Math.floor(Math.random() * cards.length)].click({ timeout: 2000 }).catch(() => {});
          await sleep(700);
        }
      }
      if (!shotReveal) {
        shotReveal = true;
        await sleep(200);
        await shot(p, 'student-reveal');
        const other = S.find((x) => x !== s && x.viewport.width > 1000);
        if (other) await shot(other.page, 'friend-sees-reveal');
      }
    }
    if (shotBoard && !paused) {
      paused = true;
      await T.getByRole('button', { name: '전체 일시 정지' }).click();
      await S[1].page.getByText(/잠시 멈췄어요/).first().waitFor({ timeout: 8000 }).catch(async (e) => {
        await shot(T, 'fail-teacher');
        await shot(S[1].page, 'fail-student');
        throw e;
      });
      ok(true, '교사 일시 정지 → 학생 화면에 정지 안내');
      await shot(T, 'teacher-monitor-paused');
      await shot(S[1].page, 'student-paused');
      await T.getByRole('button', { name: '전체 재개' }).click();
      await S[1].page.getByText(/잠시 멈췄어요/).first().waitFor({ state: 'hidden', timeout: 8000 });
      ok(true, '교사 재개 → 학생 화면 재개');
    }
    if (shotBoard && !refreshed) {
      refreshed = true;
      await S[2].page.reload();
      await S[2].page.getByText(/남은 카드|가위바위보|놀이가 끝났어요/).first().waitFor({ timeout: 15000 });
      ok(true, '학생 새로고침 → 진행 중인 게임으로 복귀');
      // 관전
      await T.getByRole('button', { name: '관전' }).first().click();
      await sleep(800);
      await shot(T, 'teacher-spectate');
      await T.getByRole('button', { name: '닫기' }).click();
    }
    if (allDone) break;
    await sleep(250);
  }
  const done = [];
  for (const s of S) done.push(await s.page.getByText(/놀이가 끝났어요|우승/).first().isVisible().catch(() => false));
  ok(done.every(Boolean), '모든 학생 화면에 결과 표시');
  await shot(S[0].page, 'student-result');
  await shot(S[4].page, 'student-result-phone');
  await S[0].page.getByRole('button', { name: '복습 퀴즈 하기' }).click();
  await S[0].page.getByText('이 낱말을 높여 말하면?').waitFor();
  const question = S[0].page.getByTestId('question');
  const before = await question.innerText();
  await sleep(3000);
  ok(before === await question.innerText(), '3초간 문제와 보기 유지');
  await question.locator('.grid button').first().click();
  await question.getByText(/정답이에요|알맞은 높임말은/).waitFor();
  const answered = await question.innerText();
  await sleep(3000);
  ok(answered === await question.innerText(), '3초간 정오 판정과 예문 유지');
  await shot(S[0].page, 'student-review');
  await question.getByRole('button', {name: '다음 문제'}).click();
  await S[0].page.getByText('2 / 6').waitFor();
  ok(true, '복습 퀴즈 한 문제씩 진행');

  await T.getByRole('button', { name: '결과 발표' }).click();
  await T.getByRole('button', { name: '결과 발표' }).last().click();
  await T.getByText('학급 전체에서 헷갈린 낱말').waitFor({ timeout: 10000 });
  await sleep(500);
  await shot(T, 'teacher-results');
  ok(true, '교사 결과 화면 (모둠별 결과 · 헷갈린 낱말)');
  const dl = T.waitForEvent('download');
  await T.getByRole('button', { name: 'CSV 내려받기' }).click();
  const file = await dl;
  const csvPath = await file.path();
  const csv = (await import('node:fs')).readFileSync(csvPath, 'utf8');
  ok(/\.csv$/.test(file.suggestedFilename()) && csv.includes('번호,이름,점수') && csv.includes('김가온'), `CSV 다운로드 (${file.suggestedFilename()}, ${csv.split('\n').length}줄)`);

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
