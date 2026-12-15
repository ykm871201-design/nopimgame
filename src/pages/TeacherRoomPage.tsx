import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LayoutGrid, MonitorPlay, Settings2, Trophy } from 'lucide-react';
import type { Group, Member, Presence, Room } from '../../shared/types';
import { useAuthUser, useLive } from '../lib/hooks';
import { Button, cx, FullCenter, Panel, Spinner } from '../components/ui';
import { RoomHeader } from '../components/teacher/RoomHeader';
import { DuplicateRequests, LobbyPanel } from '../components/teacher/LobbyPanel';
import { SettingsPanel } from '../components/teacher/SettingsPanel';
import { MonitorPanel } from '../components/teacher/MonitorPanel';
import { ResultsPanel } from '../components/teacher/ResultsPanel';

type Tab = 'lobby' | 'settings' | 'monitor' | 'results';

export default function TeacherRoomPage() {
  const { roomId = '' } = useParams();
  const { user, loading } = useAuthUser();
  const isTeacher = !!user && !user.isAnonymous;
  const room = useLive<Room>(isTeacher ? `rooms/${roomId}` : null);
  const members = useLive<Record<string, Member>>(isTeacher && room.data ? `members/${roomId}` : null);
  const groups = useLive<Record<string, Group>>(isTeacher && room.data ? `groups/${roomId}` : null);
  const presence = useLive<Record<string, Presence>>(isTeacher && room.data ? `presence/${roomId}` : null);
  const [tab, setTab] = useState<Tab | null>(null);
  const status = room.data?.status;

  // 방 상태가 바뀌면 알맞은 탭으로 이동
  useEffect(() => {
    if (status) setTab(status === 'lobby' ? 'lobby' : status === 'playing' ? 'monitor' : 'results');
  }, [status]);

  if (loading || room.loading) return <FullCenter><Spinner /></FullCenter>;
  if (!isTeacher || !room.data || room.error) {
    return (
      <FullCenter>
        <Panel className="max-w-md p-8 text-center">
          <h1 className="mb-2 text-xl font-bold">방을 열 수 없어요</h1>
          <p className="mb-5 text-ink-soft">삭제된 방이거나 다른 선생님의 방이에요.</p>
          <Link to="/teacher">
            <Button variant="primary">내 방 목록</Button>
          </Link>
        </Panel>
      </FullCenter>
    );
  }

  const r = room.data;
  const m = members.data || {};
  const p = presence.data || {};
  const activeIds = Object.entries(m).filter(([, x]) => x.status === 'active').map(([u]) => u);
  const online = activeIds.filter((u) => p[u]?.online).length;
  const current = tab ?? 'lobby';
  const tabs: { id: Tab; label: string; Icon: typeof LayoutGrid }[] = [
    { id: 'lobby', label: '대기방 · 모둠 편성', Icon: LayoutGrid },
    { id: 'settings', label: '게임 설정', Icon: Settings2 },
    { id: 'monitor', label: '실시간 관제', Icon: MonitorPlay },
    { id: 'results', label: '결과', Icon: Trophy },
  ];

  return (
    <div className="paper-bg flex min-h-full flex-col">
      <RoomHeader room={r} online={online} joined={activeIds.length} />
      <nav className="flex gap-1 overflow-x-auto border-b border-line bg-paper/70 px-3 no-scrollbar">
        {tabs.map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cx(
              'flex shrink-0 items-center gap-1.5 border-b-[3px] px-4 py-3 text-[15px] font-bold transition',
              current === id ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink',
            )}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </nav>
      <main className="mx-auto flex w-full max-w-[1500px] flex-1 flex-col gap-4 p-4">
        <DuplicateRequests roomId={roomId} members={m} presence={p} />
        {current === 'lobby' &&
          (r.status === 'lobby' ? (
            <LobbyPanel roomId={roomId} room={r} members={m} groups={groups.data || {}} presence={p} onStarted={() => setTab('monitor')} />
          ) : (
            <Panel className="p-8 text-center">
              <p className="mb-4 text-ink-soft">게임이 진행 중이라 모둠을 바꿀 수 없어요. 실시간 관제 화면에서 [대기방으로]를 누르면 다시 편성할 수 있어요.</p>
              <Button onClick={() => setTab('monitor')}>실시간 관제로</Button>
            </Panel>
          ))}
        {current === 'settings' && <SettingsPanel roomId={roomId} room={r} />}
        {current === 'monitor' && (
          <MonitorPanel roomId={roomId} room={r} groups={groups.data || {}} presence={p} onLobby={() => setTab('lobby')} onResults={() => setTab('results')} />
        )}
        {current === 'results' && <ResultsPanel roomId={roomId} room={r} />}
      </main>
    </div>
  );
}
