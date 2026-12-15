import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, GraduationCap, RotateCcw } from 'lucide-react';
import { Button, Panel, TextInput } from '../components/ui';
import { loadLastRoom } from '../lib/session';

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className={small ? 'relative h-8 w-9' : 'relative h-12 w-14'}>
        <span className="absolute left-0 top-0.5 h-[88%] w-[56%] -rotate-8 rounded-md bg-sky-500 shadow-card" />
        <span className="absolute right-0 top-0.5 h-[88%] w-[56%] rotate-8 rounded-md bg-tang-500 shadow-card" />
      </div>
      <div className="leading-tight">
        <div className={small ? 'text-base font-extrabold' : 'text-2xl font-extrabold tracking-tight'}>높임말 기억 탐험대</div>
        {!small && <div className="text-sm font-medium text-muted">국어 3-2 나 · 4단원 서로 존중하며 대화해요</div>}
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
      <div className="mx-auto flex min-h-full max-w-4xl flex-col justify-center gap-8 px-5 py-10">
        <Logo />
        <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
          <Panel className="p-6 sm:p-8">
            <h2 className="text-xl font-bold">학생으로 참여하기</h2>
            <p className="mt-1 text-ink-soft">선생님 화면의 QR코드를 찍거나, 참여 코드 6자리를 입력해요.</p>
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
                placeholder="참여 코드 6자리"
                value={code}
                maxLength={6}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className="text-center text-2xl font-bold tracking-[0.3em]"
              />
              <Button type="submit" variant="blue" size="lg" disabled={code.length !== 6}>
                <ArrowRight className="size-5" />
              </Button>
            </form>
            {last && (
              <button
                onClick={() => nav(`/room/${last.roomId}`)}
                className="mt-4 flex w-full items-center gap-3 rounded-xl border border-line bg-sand/40 px-4 py-3 text-left hover:bg-sand"
              >
                <RotateCcw className="size-5 text-sky-600" />
                <span className="flex-1">
                  <b>{last.number}번 {last.name}</b>(으)로 하던 놀이로 돌아가기
                </span>
                <ArrowRight className="size-4 text-muted" />
              </button>
            )}
          </Panel>
          <Panel className="flex flex-col justify-between gap-4 p-6 sm:p-8">
            <div>
              <h2 className="text-xl font-bold">선생님</h2>
              <p className="mt-1 text-ink-soft">방을 만들고 모둠을 편성한 뒤 놀이를 시작해요.</p>
            </div>
            <Link to="/teacher">
              <Button variant="primary" size="lg" className="w-full">
                <GraduationCap className="size-5" /> 선생님 화면으로
              </Button>
            </Link>
          </Panel>
        </div>
        <div className="grid gap-3 text-sm text-ink-soft sm:grid-cols-3">
          {[
            ['1', '파란 카드(본래의 낱말)와 주황 카드(높임의 뜻이 있는 낱말)를 한 장씩 뒤집어요.'],
            ['2', '뜻이 같은 짝이면 카드를 가져가고, 아니면 다시 뒤집어요.'],
            ['3', '친구가 고를 때도 카드 위치를 잘 기억해요. 카드를 많이 모으면 이겨요.'],
          ].map(([n, t]) => (
            <div key={n} className="flex gap-3 rounded-xl bg-paper/70 p-4">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-paper">{n}</span>
              <span>{t}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
