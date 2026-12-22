import { useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, Flag, Pause, Play, Repeat, RotateCcw, SkipForward, Trophy, UserMinus, Users, WifiOff } from 'lucide-react';
import type { GamePub, Group, Presence, Room, RoomWord } from '../../../shared/types';
import { rpc } from '../../lib/api';
import { useGame, useLive, useServerNow } from '../../lib/hooks';
import { Badge, Button, cx, Dot, Modal, Panel, useConfirm, useToast } from '../ui';
import { GameView } from '../game/GameView';
import { useTickDriver } from '../game/useTickDriver';

export function MonitorPanel({
  roomId,
  room,
  groups,
  presence,
  onLobby,
  onResults,
}: {
  roomId: string;
  room: Room;
  groups: Record<string, Group>;
  presence: Record<string, Presence>;
  onLobby: () => void;
  onResults: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [watch, setWatch] = useState<string | null>(null);
  const ids = Object.keys(room.gameIds || {}).sort((a, b) => (groups[a]?.order ?? 99) - (groups[b]?.order ?? 99));
  const words = useLive<Record<string, RoomWord>>(`roomWords/${roomId}`);

  const call = async (key: string, action: string, payload: Record<string, unknown> = {}, ok?: string) => {
    if (busy) return false;
    setBusy(key);
    try {
      await rpc(action, { roomId, expectedRound: room.round, ...payload });
      if (ok) toast(ok, 'success');
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (!ids.length) {
    return (
      <Panel className="p-10 text-center">
        <p className="mb-4 text-ink-soft">진행 중인 게임이 없어요. 대기방에서 모둠을 편성하고 게임을 시작해 주세요.</p>
        <Button onClick={onLobby}>대기방으로</Button>
      </Panel>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel className="flex flex-wrap items-center gap-2 p-3">
        {room.paused ? (
          <Button variant="success" size="lg" loading={busy === 'resume'} onClick={() => call('resume', 'resume', {}, '모든 모둠의 게임을 다시 시작했어요.')}>
            <Play className="size-5" /> 전체 재개
          </Button>
        ) : (
          <Button variant="primary" size="lg" loading={busy === 'pause'} onClick={() => call('pause', 'pause', {}, '모든 모둠의 게임을 멈췄어요.')}>
            <Pause className="size-5" /> 전체 일시 정지
          </Button>
        )}
        <Button
          variant="orange"
          loading={busy === 'results'}
          onClick={async () => {
            const ok = await confirm({ title: '결과를 발표할까요?', body: '아직 끝나지 않은 모둠은 지금 점수로 게임을 마치고, 모든 학생 화면에 결과가 보여요.', ok: '결과 발표' });
            if (ok && (await call('results', 'showResults'))) onResults();
          }}
        >
          <Trophy className="size-4" /> 결과 발표
        </Button>
        <Button
          loading={busy === 'end'}
          onClick={async () => {
            if (await confirm({ title: '모든 게임을 끝낼까요?', body: '진행 중인 모둠도 지금 점수로 끝나요.', ok: '강제 종료', danger: true }))
              call('end', 'endAll', {}, '모든 게임을 끝냈어요.');
          }}
        >
          <Flag className="size-4" /> 전체 강제 종료
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            loading={busy === 'rematch'}
            onClick={async () => {
              if (await confirm({ title: '같은 모둠으로 다시 할까요?', body: '카드를 새로 섞어 모든 모둠이 새 게임을 시작해요.', ok: '다시 하기' }))
                call('rematch', 'rematch', {}, '같은 모둠으로 새 게임을 시작했어요.');
            }}
          >
            <Repeat className="size-4" /> 같은 모둠으로 다시
          </Button>
          <Button
            loading={busy === 'lobby'}
            onClick={async () => {
              if (await confirm({ title: '대기방으로 돌아갈까요?', body: '진행 중인 게임이 사라지고, 모둠을 다시 편성할 수 있어요. 끝난 게임 결과는 남아 있어요.', ok: '대기방으로' }))
                if (await call('lobby', 'backToLobby')) onLobby();
            }}
          >
            <Users className="size-4" /> 대기방으로 (모둠 다시 편성)
          </Button>
        </div>
      </Panel>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {ids.map((gid) => (
          <GroupCard key={gid} roomId={roomId} gid={gid} presence={presence} onWatch={() => setWatch(gid)} />
        ))}
      </div>

      <Modal open={!!watch} onClose={() => setWatch(null)} wide="full" title={watch ? `${groups[watch]?.name ?? '모둠'} 관전` : ''}>
        {watch && <Spectate roomId={roomId} gid={watch} presence={presence} words={words.data} />}
      </Modal>
    </div>
  );
}

function Spectate({ roomId, gid, presence, words }: { roomId: string; gid: string; presence: Record<string, Presence>; words: Record<string, RoomWord> | null }) {
  const game = useGame(roomId, gid);
  if (!game.data) return null;
  return (
    <div className="-m-5 h-[calc(100dvh-9rem)]">
      <GameView roomId={roomId} groupId={gid} game={game.data} myUid={null} presence={presence} words={words} showRanking waitingOthers={false} spectator />
    </div>
  );
}

const PHASE: Record<GamePub['phase'], string> = { rps: '순서 정하는 중', playing: '진행 중', finished: '완료' };

function GroupCard({ roomId, gid, presence, onWatch }: { roomId: string; gid: string; presence: Record<string, Presence>; onWatch: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const game = useGame(roomId, gid);
  const now = useServerNow(1000);
  useTickDriver(roomId, gid, game.data, null, 'teacher', presence);
  const [acting, setActing] = useState(false);
  const g = game.data;
  if (!g) return <Panel className="h-48 animate-pulse p-4" />;
  const total = g.pairCount * 2;
  const claimed = Object.keys(g.claimed || {}).length;
  const uids = g.order?.length ? g.order : Object.keys(g.players);
  const offline = uids.filter((u) => !g.removed?.[u] && !presence[u]?.online);
  const done = g.phase === 'finished';
  const eff = g.paused && g.pausedAt ? g.pausedAt : now;
  const left = g.turn?.deadline ? Math.max(0, Math.ceil((g.turn.deadline - Math.max(eff, g.turn.startedAt)) / 1000)) : null;

  const act = async (action: string, payload: Record<string, unknown>, ok: string) => {
    if (!g || acting) return;
    setActing(true);
    try {
      await rpc(action, { roomId, groupId: gid, instance: g.instance, expectedV: g.v, ...payload });
      toast(ok, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setActing(false);
    }
  };

  return (
    <Panel className={cx('flex flex-col gap-3 p-4', done && 'bg-leaf-50/40')}>
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-extrabold">{g.groupName}</h3>
        {g.gameType === 'base' && <Badge tone="plum">기본형</Badge>}
        <Badge tone={done ? 'green' : g.phase === 'rps' ? 'orange' : 'blue'}>{PHASE[g.phase]}</Badge>
        {g.paused && !done && <Badge tone="dark">정지</Badge>}
        {offline.length > 0 && !done && (
          <Badge tone="red">
            <WifiOff className="size-3" /> {offline.length}명 끊김
          </Badge>
        )}
        <Button size="sm" className="ml-auto" onClick={onWatch}>
          <Eye className="size-4" /> 관전
        </Button>
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs font-semibold text-muted">
          <span>카드 진행률</span>
          <span>
            {claimed}/{total}장 {left != null && !done && g.phase === 'playing' && <>· 남은 시간 {left}초</>}
          </span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-sand">
          <motion.div className="h-full rounded-full bg-leaf-500" animate={{ width: `${(claimed / total) * 100}%` }} />
        </div>
      </div>
      <ul className="flex flex-col gap-1">
        {uids.map((u) => {
          const turn = g.turn?.uid === u && g.phase === 'playing';
          const removed = !!g.removed?.[u];
          const isWinner = done && g.final?.winners.includes(u);
          return (
            <li key={u} className={cx('flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm', turn ? 'bg-sky-50 ring-1 ring-sky-500' : 'bg-paper', removed && 'opacity-45')}>
              <Dot on={!!presence[u]?.online} />
              <span className="font-semibold">
                {g.players[u]?.number}번 {g.players[u]?.name}
              </span>
              {turn && <Badge tone="blue">차례</Badge>}
              {isWinner && <Trophy className="size-4 text-tang-500" />}
              {removed && <Badge tone="red">제외</Badge>}
              <span className="ml-auto font-extrabold tabular-nums text-leaf-600">{g.scores?.[u] ?? 0}</span>
              {!done && !removed && (
                <button
                  title="이 학생을 게임에서 제외"
                  className="rounded p-1 text-muted hover:bg-sand hover:text-brick-600"
                  onClick={async () => {
                    if (await confirm({ title: '게임에서 제외할까요?', body: `${g.players[u]?.name} 학생을 이번 게임 순서에서 빼요. 점수는 남아요.`, ok: '제외', danger: true }))
                      act('removePlayer', { uid: u }, '게임에서 제외했어요.');
                  }}
                >
                  <UserMinus className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-auto flex gap-2">
        <Button size="sm" disabled={acting || done || g.phase !== 'playing'} onClick={() => act('skipTurn', {}, '다음 학생에게 차례를 넘겼어요.')}>
          <SkipForward className="size-4" /> 차례 건너뛰기
        </Button>
        <Button
          size="sm"
          disabled={acting}
          variant="ghost"
          onClick={async () => {
            if (await confirm({ title: `${g.groupName} 게임을 초기화할까요?`, body: '이 모둠의 점수와 카드가 처음 상태로 돌아가고 새로 섞여요. 지금 모둠 구성원으로 다시 시작해요.', ok: '초기화', danger: true }))
              act('resetGroup', {}, '모둠 게임을 초기화했어요.');
          }}
        >
          <RotateCcw className="size-4" /> 초기화
        </Button>
      </div>
    </Panel>
  );
}
