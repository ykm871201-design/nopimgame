import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, GraduationCap, RotateCcw, Compass, Sun, Flag, Layers, ScanLine, Trophy } from 'lucide-react';
import { Button, Panel, TextInput } from '../components/ui';
import { loadLastRoom } from '../lib/session';
import { GAMES } from '../../shared/games';
import type { GameType } from '../../shared/types';

/** 앱 이름표. 방 안에서는 그 방의 놀이 이름을 보여 준다. */
export function Logo({ small, gameType = 'honorific' }: { small?: boolean; gameType?: GameType }) {
  return (
    <div className="flex items-center gap-3">
      <div className={small ? 'relative h-8 w-9 shrink-0' : 'relative h-12 w-14'}>
        <span className="absolute left-0 top-0.5 h-[88%] w-[56%] -rotate-8 rounded-md bg-sky-500 shadow-card grid place-items-center text-white"><Compass size={small ? 13 : 19} /></span>
        <span className="absolute right-0 top-0.5 h-[88%] w-[56%] rotate-8 rounded-md bg-tang-500 shadow-card grid place-items-center text-white"><Sun size={small ? 13 : 19} /></span>
      </div>
      <div className="leading-tight">
        <div className={small ? 'text-base font-extrabold' : 'text-2xl font-extrabold tracking-tight'}>{GAMES[gameType].title}</div>
        {!small && <div className="text-sm font-medium text-muted">국어 3-2 나 · 높임말, 낱말의 기본형 기억 놀이</div>}
      </div>
    </div>
  );
}

export function HomePage() {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const last = loadLastRoom();
  return (
    <div className="paper-bg min-h-full">
      <div className="mx-auto flex min-h-dvh max-w-[1040px] flex-col justify-center gap-5 px-5 py-8 md:px-10">
        <header className="expedition">
          <div>
            <div className="mb-4 flex items-center gap-2 text-sm font-extrabold text-leaf-600">
              <Compass size={20} /> 국어 3-2 나 · 4단원, 5단원
            </div>
            <h1 className="font-black tracking-[-.055em]"><span className="text-sky-600">높임말</span> 기억 탐험대</h1>
            <p className="mt-3 font-semibold text-ink-soft sm:text-xl">카드를 뒤집어 높임말 짝, 기본형이 같은 짝을 찾아봐요!</p>
          </div>
          <img src="/explorer.svg" alt="" width="480" height="260" />
        </header>
        <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
          <Panel className="entry-panel p-6 sm:p-8">
            <h2 className="flex items-center gap-2 text-xl font-extrabold"><Flag className="text-sky-500" /> 학생으로 참여하기</h2>
            <p className="mt-1 text-ink-soft">선생님이 보여 주신 QR코드를 찍거나 참여 코드를 입력해요.</p>
            <form
              className="mt-5 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.length === 6) nav(`/j/${code}`);
              }}
            >
              <TextInput
                inputMode="numeric"
                autoComplete="off"
                aria-label="참여 코드 6자리" placeholder="참여 코드 6자리"
                value={code}
                maxLength={6}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className="code-field min-w-0 flex-1 text-center text-2xl font-bold tracking-[.2em]"
              />
              <Button type="submit" variant="blue" size="lg" className="enter-room" disabled={code.length !== 6}>
                참여 <ArrowRight className="size-5" />
              </Button>
            </form>
            {last && (
              <button
                onClick={() => nav(`/room/${last.roomId}`)}
                className="mt-4 flex w-full items-center gap-3 rounded-xl border border-line bg-sand/40 px-4 py-3 text-left hover:bg-sand"
              >
                <RotateCcw className="size-5 text-sky-600" />
                <span className="flex-1">
                  <b>{last.number}번 {last.name}</b> · 하던 놀이 계속하기
                </span>
                <ArrowRight className="size-4 text-muted" />
              </button>
            )}
          </Panel>
          <Panel className="teacher-entry flex flex-col gap-5 p-6 sm:p-8">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-extrabold"><GraduationCap className="text-leaf-600" /> 선생님</h2>
              <p className="mt-1 text-ink-soft">방을 만들고 모둠을 편성해요.</p>
            </div>
            <Link to="/teacher" className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-leaf-600 text-lg font-bold text-white hover:brightness-95">
              선생님 화면으로 <ArrowRight className="size-5" />
            </Link>
          </Panel>
        </div>
        <ol className="mt-3 grid gap-3 px-1 text-[15px] font-semibold text-ink-soft md:grid-cols-3 md:gap-5">
          {[
            { Icon: Layers, text: '차례가 되면 카드를 두 장 뒤집어요.', color: 'text-sky-600 bg-sky-100' },
            { Icon: ScanLine, text: '짝이 맞으면 가져가요. 친구가 펼친 카드 위치도 기억해요.', color: 'text-tang-700 bg-tang-100' },
            { Icon: Trophy, text: '가장 많은 짝을 모은 친구가 이겨요.', color: 'text-leaf-600 bg-[#d7efe2]' },
          ].map(({ Icon, text, color }) => (
            <li key={text} className="flex items-center gap-3">
              <span className={`grid size-11 shrink-0 place-items-center rounded-2xl ${color}`}><Icon size={23} /></span>
              {text}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
