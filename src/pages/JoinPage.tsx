import { useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { signInAnonymously, signOut } from 'firebase/auth';
import { ArrowLeft } from 'lucide-react';
import { auth } from '../lib/firebase';
import { rpc } from '../lib/api';
import { useAuthUser } from '../lib/hooks';
import { loadLastRoom, saveLastRoom } from '../lib/session';
import { Button, Panel, TextInput, useToast } from '../components/ui';
import { Logo } from './HomePage';

export function JoinPage() {
  const params = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuthUser();
  const last = loadLastRoom();
  const initialCode = (params.code || sp.get('code') || '').replace(/\D/g, '').slice(0, 6);
  const same = last && last.code === initialCode;
  const [code, setCode] = useState(initialCode);
  const [number, setNumber] = useState(same ? String(last!.number) : '');
  const [name, setName] = useState(same ? last!.name : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const teacherSignedIn = !!user && !user.isAnonymous;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = Number(number);
    if (code.length !== 6) return setError('참여 코드 6자리를 입력해 주세요.');
    if (!Number.isInteger(n) || n < 1 || n > 99) return setError('번호를 1~99 사이 숫자로 입력해 주세요.');
    if (!name.trim()) return setError('이름을 입력해 주세요.');
    setBusy(true);
    try {
      if (!auth.currentUser) await signInAnonymously(auth);
      const r = await rpc<{ roomId: string; status: string }>('join', { code, number: n, name: name.trim() });
      saveLastRoom({ roomId: r.roomId, code, name: name.trim(), number: n });
      nav(`/room/${r.roomId}`, { replace: true });
    } catch (err) {
      const msg = (err as Error).message || '참여하지 못했어요.';
      setError(msg);
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="paper-bg min-h-full">
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-5 py-8">
        <div className="flex items-center justify-between">
          <Logo small />
          <Link to="/" className="flex items-center gap-1 text-sm font-semibold text-muted">
            <ArrowLeft className="size-4" /> 처음으로
          </Link>
        </div>
        <Panel className="p-6 sm:p-7">
          <h1 className="text-2xl font-extrabold">놀이에 참여하기</h1>
          <p className="mt-1 text-ink-soft">번호와 이름을 쓰고 참여하기를 눌러요.</p>
          {teacherSignedIn ? (
            <div className="mt-5 rounded-xl bg-tang-50 p-4 text-[15px] text-tang-700">
              이 브라우저는 선생님 계정({user!.email})으로 로그인되어 있어요. 학생으로 참여하려면 다른 기기나 시크릿 창을 쓰거나
              로그아웃해 주세요.
              <Button size="sm" className="mt-3" onClick={() => signOut(auth)}>
                로그아웃
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-5 flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-bold text-ink-soft">참여 코드</span>
                <TextInput
                  inputMode="numeric"
                  value={code}
                  maxLength={6}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  className="text-center text-2xl font-bold tracking-[0.3em]"
                  placeholder="000000"
                />
              </label>
              <div className="grid grid-cols-[min(32%,110px)_minmax(0,1fr)] gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-bold text-ink-soft">번호</span>
                  <TextInput
                    inputMode="numeric"
                    value={number}
                    maxLength={2}
                    autoFocus={!!initialCode}
                    onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))}
                    placeholder="예) 7"
                    className="text-center text-xl font-bold"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-bold text-ink-soft">이름</span>
                  <TextInput value={name} maxLength={10} onChange={(e) => setName(e.target.value)} placeholder="이름" className="text-xl font-bold" />
                </label>
              </div>
              {error && <p className="rounded-lg bg-brick-50 px-3 py-2 text-sm font-semibold text-brick-600">{error}</p>}
              <Button type="submit" variant="blue" size="lg" loading={busy}>
                참여하기
              </Button>
              <p className="text-center text-xs text-muted">이름 대신 수업에서 쓰는 별명을 적어도 돼요.</p>
            </form>
          )}
        </Panel>
      </div>
    </div>
  );
}
