import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { BookText, DoorOpen, LogOut, Plus, Trash2 } from 'lucide-react';
import { auth } from '../lib/firebase';
import { rpc } from '../lib/api';
import { useAuthUser, useLive } from '../lib/hooks';
import { Button, FullCenter, Panel, Spinner, TextInput, useConfirm, useToast } from '../components/ui';
import type { GameType } from '../../shared/types';
import { GamePicker } from '../components/teacher/GamePicker';
import { Logo } from './HomePage';

const AUTH_ERRORS: Record<string, string> = {
  'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않아요.',
  'auth/wrong-password': '비밀번호가 맞지 않아요.',
  'auth/user-not-found': '가입된 이메일이 아니에요.',
  'auth/email-already-in-use': '이미 가입된 이메일이에요. 로그인해 주세요.',
  'auth/weak-password': '비밀번호는 6자 이상이어야 해요.',
  'auth/invalid-email': '이메일 형식을 확인해 주세요.',
  'auth/popup-closed-by-user': '로그인 창이 닫혔어요.',
  'auth/operation-not-allowed': 'Firebase 콘솔에서 이 로그인 방법을 켜 주세요.',
  'auth/unauthorized-domain': '이 주소가 Firebase 승인된 도메인에 없어요. README의 인증 설정을 확인해 주세요.',
};
export const authMessage = (e: unknown) => AUTH_ERRORS[(e as { code?: string }).code ?? ''] ?? (e as Error).message;

function TeacherLogin() {
  const toast = useToast();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const google = async () => {
    setBusy(true);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (e) {
      toast(authMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'login') await signInWithEmailAndPassword(auth, email.trim(), pw);
      else {
        const c = await createUserWithEmailAndPassword(auth, email.trim(), pw);
        if (name.trim()) await updateProfile(c.user, { displayName: name.trim() });
        await c.user.getIdToken(true);
      }
    } catch (err) {
      toast(authMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    if (!email.trim()) return toast('이메일을 먼저 입력해 주세요.', 'error');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      toast('비밀번호 재설정 메일을 보냈어요.', 'success');
    } catch (e) {
      toast(authMessage(e), 'error');
    }
  };

  return (
    <FullCenter>
      <div className="flex w-full max-w-md flex-col gap-6">
        <Logo />
        <Panel className="p-6 sm:p-7">
          <h1 className="text-xl font-bold">선생님 로그인</h1>
          <p className="mt-1 text-sm text-ink-soft">방 만들기와 모둠 편성, 관제 화면은 선생님 계정으로 사용해요.</p>
          <Button className="mt-5 w-full" size="lg" onClick={google} loading={busy}>
            <svg viewBox="0 0 48 48" className="size-5">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
              <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
            </svg>
            Google 계정으로 로그인
          </Button>
          <div className="my-5 flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-line" /> 또는 이메일 <span className="h-px flex-1 bg-line" />
          </div>
          <form onSubmit={submit} className="flex flex-col gap-3">
            {mode === 'signup' && <TextInput placeholder="이름 (예: 김하늘 선생님)" value={name} onChange={(e) => setName(e.target.value)} />}
            <TextInput type="email" placeholder="이메일" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <TextInput type="password" placeholder="비밀번호 (6자 이상)" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} />
            <Button type="submit" variant="primary" size="lg" loading={busy}>
              {mode === 'login' ? '로그인' : '가입하고 시작하기'}
            </Button>
          </form>
          <div className="mt-4 flex justify-between text-sm">
            <button className="font-semibold text-sky-600" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
              {mode === 'login' ? '이메일로 가입하기' : '이미 계정이 있어요'}
            </button>
            {mode === 'login' && (
              <button className="text-muted" onClick={reset}>
                비밀번호 찾기
              </button>
            )}
          </div>
        </Panel>
        <Link to="/" className="text-center text-sm font-semibold text-muted">
          학생 참여 화면으로
        </Link>
      </div>
    </FullCenter>
  );
}

export default function TeacherHomePage() {
  const { user, loading } = useAuthUser();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const isTeacher = !!user && !user.isAnonymous;
  const rooms = useLive<Record<string, { title: string; code: string; createdAt: number }>>(isTeacher ? `teacherRooms/${user!.uid}` : null);
  const [title, setTitle] = useState('');
  const [gameType, setGameType] = useState<GameType>('honorific');
  const [busy, setBusy] = useState(false);

  if (loading) return <FullCenter><Spinner /></FullCenter>;
  if (!isTeacher) return <TeacherLogin />;

  const create = async () => {
    setBusy(true);
    try {
      const r = await rpc<{ roomId: string }>('createRoom', { title: title.trim() || undefined, gameType });
      nav(`/teacher/room/${r.roomId}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string, t: string) => {
    const ok = await confirm({
      title: '방을 삭제할까요?',
      body: `'${t}' 방과 학생 이름·번호, 게임 기록이 모두 삭제돼요. 되돌릴 수 없어요.`,
      ok: '삭제',
      danger: true,
    });
    if (!ok) return;
    try {
      await rpc('deleteRoom', { roomId: id });
      toast('방을 삭제했어요.', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const list = Object.entries(rooms.data || {}).sort((a, b) => b[1].createdAt - a[1].createdAt);

  return (
    <div className="paper-bg min-h-full">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 px-5 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Logo />
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">{user!.displayName || user!.email}</span>
            <Button size="sm" variant="ghost" onClick={() => signOut(auth)}>
              <LogOut className="size-4" /> 로그아웃
            </Button>
          </div>
        </div>
        <Panel className="p-6">
          <h2 className="text-lg font-bold">새 놀이 방 만들기</h2>
          <div className="mt-3">
            <GamePicker value={gameType} onChange={setGameType} />
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <TextInput placeholder="방 이름 (예: 3학년 2반 국어)" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} />
            <Button variant="primary" size="lg" onClick={create} loading={busy} className="shrink-0">
              <Plus className="size-5" /> 방 만들기
            </Button>
          </div>
        </Panel>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">내 방</h2>
          <Link to="/teacher/words">
            <Button size="sm">
              <BookText className="size-4" /> 낱말 관리
            </Button>
          </Link>
        </div>
        {list.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">아직 만든 방이 없어요.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {list.map(([id, r]) => (
              <Panel key={id} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold">{r.title}</div>
                  <div className="text-sm text-muted">
                    코드 <b className="tracking-wider text-ink-soft">{r.code}</b> · {new Date(r.createdAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </div>
                </div>
                <Button size="sm" variant="ghost" onClick={() => remove(id, r.title)} aria-label="삭제">
                  <Trash2 className="size-4" />
                </Button>
                <Link to={`/teacher/room/${id}`}>
                  <Button size="sm" variant="primary">
                    <DoorOpen className="size-4" /> 열기
                  </Button>
                </Link>
              </Panel>
            ))}
          </div>
        )}
        <p className="text-xs text-muted">방은 생성 또는 마지막 게임 시작 24시간 후 만료돼요. 만료된 방은 매일 한 번 정리해요.</p>
      </div>
    </div>
  );
}
