import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ref, set } from 'firebase/database';
import { motion } from 'framer-motion';
import { Check, Clock, Users, WifiOff } from 'lucide-react';
import type { Group, Member, Presence, Room, RoomWord } from '../../shared/types';
import { normalizeSettings } from '../../shared/types';
import { GAMES, gameTypeOf } from '../../shared/games';
import { db } from '../lib/firebase';
import { rpc } from '../lib/api';
import { useAuthUser, useConnected, useGame, useLive } from '../lib/hooks';
import { startPresence } from '../lib/presence';
import { setSoundEnabled } from '../lib/sound';
import { clearLastRoom } from '../lib/session';
import { Badge, Button, cx, Dot, FullCenter, Panel, Spinner, useToast } from '../components/ui';
import { GameView } from '../components/game/GameView';
import { useTickDriver } from '../components/game/useTickDriver';
import { Logo } from './HomePage';

export function StudentRoomPage() {
  const { roomId = '' } = useParams();
  const nav = useNavigate();
  const { user, loading } = useAuthUser();
  const uid = user?.uid ?? null;
  const me = useLive<Member>(uid ? `members/${roomId}/${uid}` : null);
  const active = me.data?.status === 'active';
  const room = useLive<Room>(uid && me.data ? `rooms/${roomId}` : null);
  const presence = useLive<Record<string, Presence>>(active ? `presence/${roomId}` : null);
  const connected = useConnected();

  useEffect(() => {
    if (!loading && !user) nav('/join', { replace: true });
  }, [loading, user, nav]);

  useEffect(() => {
    if (!uid || !active) return;
    return startPresence(roomId, uid);
  }, [roomId, uid, active]);

  useEffect(() => {
    if (room.data) setSoundEnabled(normalizeSettings(room.data.settings).soundOn);
  }, [room.data]);

  if (loading || me.loading || (me.data && room.loading && !room.data)) {
    return (
      <FullCenter>
        <Spinner label="방에 들어가는 중…" />
      </FullCenter>
    );
  }

  if (!me.data || me.error || room.error || !room.data) {
    return (
      <FullCenter>
        <Panel className="max-w-md p-8 text-center">
          <h1 className="mb-2 text-xl font-bold">방에 참여한 기록이 없어요</h1>
          <p className="mb-5 text-ink-soft">선생님이 방을 닫았거나 방에서 나가게 했을 수 있어요. 참여 코드로 다시 들어와 주세요.</p>
          <Link to="/join" onClick={clearLastRoom}>
            <Button variant="blue" size="lg">
              다시 참여하기
            </Button>
          </Link>
        </Panel>
      </FullCenter>
    );
  }

  if (me.data.status === 'pending') return <PendingScreen me={me.data} />;

  const r = room.data;
  return (
    <div className="h-dvh">
      {!connected && (
        <div className="fixed left-1/2 top-3 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-brick-600 px-4 py-2 text-sm font-semibold text-white shadow-lift">
          <WifiOff className="size-4" /> 인터넷 연결이 끊겼어요. 다시 연결하는 중…
        </div>
      )}
      {r.status === 'lobby' || !me.data.groupId ? (
        <StudentLobby roomId={roomId} uid={uid!} me={me.data} room={r} presence={presence.data} />
      ) : (
        <StudentGame roomId={roomId} uid={uid!} groupId={me.data.groupId} room={r} presence={presence.loading || presence.error ? null : presence.data ?? {}} />
      )}
    </div>
  );
}

function PendingScreen({ me }: { me: Member }) {
  return (
    <FullCenter>
      <Panel className="max-w-md p-8 text-center">
        <Clock className="mx-auto mb-3 size-10 text-tang-500" />
        <h1 className="mb-2 text-xl font-bold">선생님의 확인을 기다리고 있어요</h1>
        <p className="text-ink-soft">
          {me.number}번으로 이미 접속한 기기가 있어요. 선생님이 확인하면 놀이에 들어갈 수 있어요.
          <br />
          혹시 번호를 잘못 썼다면 처음으로 돌아가 다시 입력해 주세요.
        </p>
        <Link to="/join" className="mt-5 inline-block">
          <Button>번호 다시 입력하기</Button>
        </Link>
      </Panel>
    </FullCenter>
  );
}

function StudentLobby({
  roomId,
  uid,
  me,
  room,
  presence,
}: {
  roomId: string;
  uid: string;
  me: Member;
  room: Room;
  presence: Record<string, Presence> | null;
}) {
  const toast = useToast();
  const members = useLive<Record<string, Member>>(`members/${roomId}`);
  const groups = useLive<Record<string, Group>>(`groups/${roomId}`);
  const [busy, setBusy] = useState<string | null>(null);
  const settings = normalizeSettings(room.settings);
  const gameType = gameTypeOf(room.gameType);
  const all = members.data || {};
  const online = Object.entries(presence || {}).filter(([u, p]) => p.online && all[u]?.status === 'active').length;
  const groupList = Object.entries(groups.data || {}).sort((a, b) => a[1].order - b[1].order);
  const myGroup = me.groupId ? groups.data?.[me.groupId] : null;
  const mates = Object.entries(all)
    .filter(([, m]) => m.status === 'active' && me.groupId && m.groupId === me.groupId)
    .sort((a, b) => a[1].number - b[1].number);
  const selfMode = room.groupingMode === 'self' && !room.groupsLocked && room.status === 'lobby';

  const choose = async (gid: string | null) => {
    setBusy(gid ?? 'none');
    try {
      await rpc('chooseGroup', { roomId, groupId: gid });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const toggleReady = () => set(ref(db, `members/${roomId}/${uid}/ready`), !me.ready).catch((e) => toast(e.message, 'error'));

  return (
    <div className="paper-bg h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Logo small gameType={gameType} />
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
            <Users className="size-4" /> 접속한 친구 {online}명
          </div>
        </div>

        <Panel className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <div className="flex-1">
            <p className="text-sm font-semibold text-muted">
              {room.title} · {GAMES[gameType].label} 놀이
            </p>
            <h1 className="text-2xl font-extrabold">
              {me.number}번 {me.name}
            </h1>
            <p className="mt-1 font-semibold text-ink-soft">
              {myGroup ? (
                <>
                  <span className="text-sky-700">{myGroup.name}</span>
                  {room.groupsLocked ? '에서 기다리고 있어요.' : '에 들어갔어요.'}
                </>
              ) : selfMode ? (
                '아래에서 함께할 모둠을 골라 주세요.'
              ) : (
                '선생님이 모둠을 정하고 있어요.'
              )}
            </p>
          </div>
          <Button
            size="lg"
            variant={me.ready ? 'success' : 'secondary'}
            onClick={toggleReady}
            className="min-w-44"
          >
            {me.ready ? (
              <>
                <Check className="size-5" /> 준비 완료!
              </>
            ) : (
              '준비 완료 누르기'
            )}
          </Button>
        </Panel>

        {myGroup && (
          <Panel className="p-5">
            <h2 className="mb-3 font-bold">{myGroup.name} 친구들</h2>
            <div className="flex flex-wrap gap-2">
              {mates.map(([u, m]) => (
                <span
                  key={u}
                  className={cx(
                    'flex items-center gap-2 rounded-xl border px-3 py-2 font-semibold',
                    u === uid ? 'border-sky-500 bg-sky-50' : 'border-line bg-paper',
                  )}
                >
                  <Dot on={presence?.[u]?.online !== false} />
                  {m.number}번 {m.name}
                  {m.ready && <Check className="size-4 text-leaf-500" />}
                </span>
              ))}
            </div>
          </Panel>
        )}

        {selfMode && (
          <Panel className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">모둠 고르기</h2>
              <span className="text-sm text-muted">한 모둠에 {settings.groupSize}명까지</span>
            </div>
            {groupList.length === 0 ? (
              <p className="text-ink-soft">선생님이 모둠을 만들 때까지 기다려 주세요.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                {groupList.map(([gid, g]) => {
                  const inG = Object.values(all).filter((m) => m.status === 'active' && m.groupId === gid);
                  const full = inG.length >= settings.groupSize;
                  const mine = me.groupId === gid;
                  return (
                    <button
                      key={gid}
                      disabled={(full && !mine) || !!busy}
                      onClick={() => choose(mine ? null : gid)}
                      className={cx(
                        'flex min-h-28 flex-col rounded-2xl border-2 p-3 text-left transition',
                        mine ? 'border-sky-500 bg-sky-50' : full ? 'border-line bg-sand/50 opacity-60' : 'border-line bg-paper hover:border-sky-200',
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold">{g.name}</span>
                        <Badge tone={full ? 'red' : 'neutral'}>
                          {inG.length}/{settings.groupSize}
                        </Badge>
                      </div>
                      <div className="mt-2 text-sm text-ink-soft">{inG.map((m) => m.name).join(', ') || '아직 아무도 없어요'}</div>
                      <div className="mt-auto pt-2 text-xs font-semibold text-muted">{mine ? '다시 누르면 나가요' : full ? '정원이 찼어요' : '이 모둠 고르기'}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </Panel>
        )}

        {room.status === 'lobby' && !selfMode && (
          <div className="mx-auto mt-3 flex flex-wrap items-center justify-center gap-5 rounded-3xl bg-paper/65 px-6 py-4">
            <img src="/explorer.svg" className="w-40 sm:w-56" alt="" />
            <div className="text-center sm:text-left">
              <h2 className="mb-3 text-lg font-extrabold">이렇게 짝을 찾아요</h2>
              {gameType === 'base' ? <BaseExample /> : <HonorificExample />}
            </div>
          </div>
        )}
        <motion.p
          animate={{ opacity: [0.55, 1, 0.55] }}
          transition={{ repeat: Infinity, duration: 2.4 }}
          className="py-4 text-center font-semibold text-ink-soft"
        >
          {room.status !== 'lobby' && !me.groupId
            ? '이번 판에는 모둠이 정해지지 않았어요. 선생님께 알려 주세요.'
            : '선생님이 게임을 시작하면 화면이 자동으로 바뀌어요.'}
        </motion.p>
      </div>
    </div>
  );
}

function HonorificExample() {
  return (
    <>
      <div className="flex items-center justify-center gap-3 sm:justify-start">
        <b className="rounded-xl border-2 border-sky-500 bg-sky-50 px-6 py-3 text-2xl text-sky-700">밥</b>
        <span aria-hidden className="text-xl text-muted">→</span>
        <b className="rounded-xl border-2 border-tang-500 bg-tang-50 px-6 py-3 text-2xl text-tang-700">진지</b>
      </div>
      <p className="mt-3 font-medium text-ink-soft">할머니께서 진지를 잡수세요.</p>
    </>
  );
}

function BaseExample() {
  return (
    <>
      <div className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
        {['막고', '막으니'].map((w) => (
          <b key={w} className="rounded-xl border-2 border-plum-500 bg-plum-50 px-5 py-3 text-2xl text-plum-700">
            {w}
          </b>
        ))}
        <span aria-hidden className="text-xl text-muted">→</span>
        <b className="rounded-xl bg-plum-500 px-5 py-3 text-2xl text-white">막다</b>
      </div>
      <p className="mt-3 font-medium text-ink-soft">기본형이 같은 두 장을 찾고, 기본형을 맞히면 카드를 가져가요.</p>
    </>
  );
}

function StudentGame({
  roomId,
  uid,
  groupId,
  room,
  presence,
}: {
  roomId: string;
  uid: string;
  groupId: string;
  room: Room;
  presence: Record<string, Presence> | null;
}) {
  const game = useGame(roomId, groupId);
  const words = useLive<Record<string, RoomWord>>(`roomWords/${roomId}`);
  const settings = useMemo(() => normalizeSettings(room.settings), [room.settings]);
  useTickDriver(roomId, groupId, game.data, uid, 'student', presence);

  if (game.loading) return <FullCenter><Spinner label="게임을 불러오는 중…" /></FullCenter>;
  if (!game.data || game.error) {
    return (
      <FullCenter>
        <Panel className="max-w-md p-8 text-center">
          <h1 className="mb-2 text-xl font-bold">이번 판에는 참여하지 않아요</h1>
          <p className="text-ink-soft">게임이 시작된 뒤에 모둠이 바뀌었어요. 선생님이 모둠 게임을 다시 시작하면 함께할 수 있어요.</p>
        </Panel>
      </FullCenter>
    );
  }
  return (
    <GameView
      roomId={roomId}
      groupId={groupId}
      game={game.data}
      myUid={uid}
      presence={presence}
      words={words.data}
      showRanking={settings.showRanking}
      waitingOthers={room.status === 'playing'}
    />
  );
}
