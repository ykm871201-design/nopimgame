import { useMemo, useState } from 'react';
import { ref, update } from 'firebase/database';
import { AlertTriangle, Check, Lock, LockOpen, Play, Plus, Shuffle, Trash2, UserX, X } from 'lucide-react';
import { assignRandom, planGroups } from '../../../shared/grouping';
import { normalizeSettings, type Group, type GroupingMode, type Member, type Presence, type Room } from '../../../shared/types';
import { gameTypeOf } from '../../../shared/games';
import { useWordChoices } from '../../lib/useTeacherWords';
import { db } from '../../lib/firebase';
import { rpc } from '../../lib/api';
import { Badge, Button, cx, Dot, Panel, Segmented, Stepper, Toggle, useConfirm, useToast } from '../ui';

type Entry = [string, Member];

export function LobbyPanel({
  roomId,
  room,
  members,
  groups,
  presence,
  onStarted,
}: {
  roomId: string;
  room: Room;
  members: Record<string, Member>;
  groups: Record<string, Group>;
  presence: Record<string, Presence>;
  onStarted: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const settings = normalizeSettings(room.settings);
  const { words, loading: wordsLoading } = useWordChoices(room.ownerUid, gameTypeOf(room.gameType));
  const enoughWords = words.filter((word) => !settings.wordIds?.length || settings.wordIds.includes(word.id)).length >= 2;
  const [selected, setSelected] = useState<string | null>(null);
  const [onlineOnly, setOnlineOnly] = useState(true);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const locked = room.groupsLocked;

  const active: Entry[] = useMemo(
    () => Object.entries(members).filter(([, m]) => m.status === 'active').sort((a, b) => a[1].number - b[1].number),
    [members],
  );
  const groupList = useMemo(() => Object.entries(groups).sort((a, b) => a[1].order - b[1].order), [groups]);
  const isOnline = (uid: string) => !!presence[uid]?.online;
  const byGroup = (gid: string | null) => active.filter(([, m]) => (gid ? m.groupId === gid : !m.groupId || !groups[m.groupId]));

  const setSetting = (patch: Partial<typeof settings>) =>
    update(ref(db, `rooms/${roomId}/settings`), patch).catch((e) => toast(e.message, 'error'));
  const setMode = (mode: GroupingMode) => update(ref(db, `rooms/${roomId}`), { groupingMode: mode }).catch((e) => toast(e.message, 'error'));

  const move = async (uid: string, gid: string | null) => {
    if (locked) return;
    setSelected(null);
    if (gid && byGroup(gid).length >= 6 && members[uid]?.groupId !== gid) {
      toast('한 모둠은 6명까지예요.', 'error');
      return;
    }
    try {
      await update(ref(db), { [`members/${roomId}/${uid}/groupId`]: gid });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const randomize = async () => {
    const pool = active.filter(([u]) => !onlineOnly || isOnline(u)).map(([u]) => u);
    if (pool.length === 0) return toast('편성할 학생이 없어요.', 'error');
    const plan = planGroups(pool.length, settings.groupSize, settings.groupCount);
    const parts = assignRandom(pool, plan);
    const updates: Record<string, unknown> = {};
    const newGroups: Record<string, Group> = {};
    parts.forEach((_, i) => (newGroups[`g${i + 1}`] = { name: `${i + 1}모둠`, order: i + 1 }));
    updates[`groups/${roomId}`] = newGroups;
    for (const [u] of active) updates[`members/${roomId}/${u}/groupId`] = null;
    parts.forEach((uids, i) => uids.forEach((u) => (updates[`members/${roomId}/${u}/groupId`] = `g${i + 1}`)));
    try {
      await update(ref(db), updates);
      toast(`${pool.length}명을 ${plan.count}개 모둠(${plan.sizes.join('·')}명)으로 나눴어요.${plan.warning ? ' ' + plan.warning : ''}`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  // 아직 학생이 없으면 한 반 24명 기준으로 모둠 수를 정한다 (모둠 수를 직접 정했다면 그 값)
  const emptyCount = settings.groupCount || Math.max(1, Math.ceil((active.length || 24) / settings.groupSize));
  const makeEmptyGroups = async () => {
    const n = emptyCount;
    const newGroups: Record<string, Group> = {};
    for (let i = 1; i <= n; i++) newGroups[`g${i}`] = { name: `${i}모둠`, order: i };
    const updates: Record<string, unknown> = { [`groups/${roomId}`]: newGroups };
    for (const [u] of active) updates[`members/${roomId}/${u}/groupId`] = null;
    await update(ref(db), updates).catch((e) => toast(e.message, 'error'));
  };

  const addGroup = async () => {
    const maxOrder = Math.max(0, ...groupList.map(([, g]) => g.order));
    let i = maxOrder + 1;
    while (groups[`g${i}`]) i++;
    await update(ref(db), { [`groups/${roomId}/g${i}`]: { name: `${maxOrder + 1}모둠`, order: maxOrder + 1 } }).catch((e) =>
      toast(e.message, 'error'),
    );
  };

  const removeGroup = async (gid: string) => {
    const inG = byGroup(gid);
    if (inG.length && !(await confirm({ title: `${groups[gid].name}을 삭제할까요?`, body: `${inG.length}명은 미배정으로 옮겨져요.`, ok: '삭제', danger: true })))
      return;
    const updates: Record<string, unknown> = { [`groups/${roomId}/${gid}`]: null };
    for (const [u] of inG) updates[`members/${roomId}/${u}/groupId`] = null;
    await update(ref(db), updates).catch((e) => toast(e.message, 'error'));
  };

  const renameGroup = async (gid: string) => {
    const name = window.prompt('모둠 이름', groups[gid].name)?.trim();
    if (!name) return;
    await update(ref(db), { [`groups/${roomId}/${gid}/name`]: name.slice(0, 20) }).catch((e) => toast(e.message, 'error'));
  };

  const kick = async (uid: string) => {
    const m = members[uid];
    if (!(await confirm({ title: '학생을 방에서 내보낼까요?', body: `${m.number}번 ${m.name} 학생의 접속 기록이 지워져요. 다시 참여 코드로 들어올 수 있어요.`, ok: '내보내기', danger: true })))
      return;
    try {
      await rpc('kick', { roomId, uid });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const toggleLock = () => update(ref(db, `rooms/${roomId}`), { groupsLocked: !locked }).catch((e) => toast(e.message, 'error'));

  const start = async () => {
    const unassigned = byGroup(null);
    const small = groupList.filter(([gid]) => {
      const n = byGroup(gid).length;
      return n > 0 && n < 2;
    });
    const empty = groupList.filter(([gid]) => byGroup(gid).length === 0);
    const offline = active.filter(([u, m]) => m.groupId && groups[m.groupId] && !isOnline(u));
    const assigned = active.length - unassigned.length;
    if (assigned === 0) return toast('모둠에 배정된 학생이 없어요. 먼저 모둠을 편성해 주세요.', 'error');
    const warnings: string[] = [];
    if (unassigned.length) warnings.push(`모둠이 없는 학생 ${unassigned.length}명: ${unassigned.map(([, m]) => m.name).join(', ')}`);
    if (small.length) warnings.push(`2명보다 적은 모둠: ${small.map(([, g]) => g.name).join(', ')}`);
    if (empty.length) warnings.push(`학생이 없는 모둠(게임 없음): ${empty.map(([, g]) => g.name).join(', ')}`);
    if (offline.length) warnings.push(`연결이 끊긴 학생 ${offline.length}명: ${offline.map(([, m]) => m.name).join(', ')}`);
    const ok = await confirm({
      title: warnings.length ? '확인이 필요한 점이 있어요' : '게임을 시작할까요?',
      body: (
        <div className="space-y-2">
          {warnings.map((w) => (
            <p key={w} className="flex gap-2 rounded-lg bg-tang-50 px-3 py-2 text-tang-700">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {w}
            </p>
          ))}
          <p>
            {groupList.length - empty.length}개 모둠, {assigned}명이 함께 시작해요. 모든 학생 화면이 게임 화면으로 바뀌어요.
          </p>
        </div>
      ),
      ok: warnings.length ? '그래도 시작' : '시작',
    });
    if (!ok) return;
    setStarting(true);
    try {
      const r = await rpc<{ pairs: number; wanted: number }>('startGames', { roomId, expectedRound: room.round });
      if (r.pairs < r.wanted) toast(`고른 낱말이 ${r.pairs}쌍이라 ${r.pairs}쌍으로 시작했어요.`);
      onStarted();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const readyCount = active.filter(([, m]) => m.ready).length;

  const chip = ([uid, m]: Entry) => (
    <div
      key={uid}
      aria-disabled={locked}
      draggable={!locked}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', uid);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => !locked && setSelected(selected === uid ? null : uid)}
      className={cx(
        'flex cursor-grab select-none items-center gap-2 rounded-lg border bg-white px-2.5 py-1.5 text-sm font-semibold shadow-sm active:cursor-grabbing',
        selected === uid ? 'border-sky-500 ring-2 ring-sky-500/30' : 'border-line',
      )}
    >
      <Dot on={isOnline(uid)} />
      <span className="tabular-nums text-muted">{m.number}</span>
      <span className="truncate">{m.name}</span>
      {m.ready && <Check className="size-3.5 shrink-0 text-leaf-500" />}
    </div>
  );

  const column = (gid: string | null, title: string, extra?: React.ReactNode) => {
    const list = byGroup(gid);
    const key = gid ?? '__none';
    const tooSmall = gid && list.length > 0 && list.length < 2;
    return (
      <div
        key={key}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(key);
        }}
        onDragLeave={() => setDragOver(null)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(null);
          const uid = e.dataTransfer.getData('text/plain');
          if (uid) move(uid, gid);
        }}
        className={cx(
          'flex min-h-32 flex-col rounded-2xl border-2 p-2.5 transition-colors',
          gid ? 'bg-paper' : 'bg-sand/40',
          dragOver === key ? 'border-sky-500 bg-sky-50' : tooSmall ? 'border-tang-200' : 'border-line',
        )}
      >
        <div className="mb-2 flex items-center gap-1.5">
          <button className="truncate font-bold hover:underline" onClick={() => gid && renameGroup(gid)} title={gid ? '이름 바꾸기' : undefined}>
            {title}
          </button>
          <Badge tone={tooSmall ? 'orange' : gid && list.length > settings.groupSize ? 'red' : 'neutral'}>{list.length}명</Badge>
          <span className="ml-auto flex items-center">{extra}</span>
        </div>
        {!locked && selected && members[selected]?.groupId !== gid && (
          <button onClick={() => move(selected, gid)} className="mb-2 rounded-lg border-2 border-dashed border-sky-500 bg-sky-50 py-1.5 text-sm font-bold text-sky-700">
            여기로 옮기기
          </button>
        )}
        <div className="flex flex-col gap-1.5">{list.map(chip)}</div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold">편성 방식</span>
          <Segmented<GroupingMode>
            value={room.groupingMode}
            onChange={setMode}
            disabled={locked}
            options={[
              { value: 'random', label: '무작위' },
              { value: 'manual', label: '직접' },
              { value: 'self', label: '학생 자율' },
            ]}
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-ink-soft">모둠당</span>
          <Stepper value={settings.groupSize} min={2} max={6} suffix="명" onChange={(v) => setSetting({ groupSize: v })} disabled={locked} />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-ink-soft">모둠 수</span>
          <Stepper
            value={settings.groupCount}
            min={0}
            max={15}
            onChange={(v) => setSetting({ groupCount: v })}
            disabled={locked}
            format={(v) => (v === 0 ? '자동' : `${v}개`)}
          />
        </div>
        {room.groupingMode === 'random' && (
          <>
            <label className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
              <Toggle checked={onlineOnly} onChange={setOnlineOnly} disabled={locked} /> 접속 중인 학생만
            </label>
            <Button variant="blue" onClick={randomize} disabled={locked}>
              <Shuffle className="size-4" /> {groupList.length ? '다시 섞기' : '무작위 편성'}
            </Button>
          </>
        )}
        {room.groupingMode !== 'random' && (
          <Button onClick={makeEmptyGroups} disabled={locked}>
            <Plus className="size-4" /> 빈 모둠 {emptyCount}개 만들기
          </Button>
        )}
        <p className="w-full text-xs text-muted">
          {room.groupingMode === 'self'
            ? '학생 화면에서 모둠을 고를 수 있어요. 정원이 찬 모둠은 고를 수 없어요. 선생님은 언제든 학생을 옮길 수 있어요.'
            : '학생을 끌어다 다른 모둠에 놓거나, 학생을 누른 뒤 옮길 모둠의 [여기로 옮기기]를 눌러요. 모둠 이름을 누르면 이름을 바꿀 수 있어요.'}
        </p>
      </Panel>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {column(null, '미배정')}
        {groupList.map(([gid, g]) =>
          column(
            gid,
            g.name,
            !locked && (
              <button onClick={() => removeGroup(gid)} className="rounded p-1 text-muted hover:bg-sand hover:text-brick-600" aria-label="모둠 삭제">
                <Trash2 className="size-4" />
              </button>
            ),
          ),
        )}
        {!locked && (
          <button onClick={addGroup} className="flex min-h-32 items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line font-semibold text-muted hover:bg-paper">
            <Plus className="size-4" /> 모둠 추가
          </button>
        )}
      </div>

      <Panel className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 p-3 shadow-lift">
        <span className="text-sm text-ink-soft">
          참여 <b>{active.length}</b>명 · 준비 완료 <b>{readyCount}</b>명 · 미배정 <b>{byGroup(null).length}</b>명
        </span>
        <div className="ml-auto flex gap-2">
          <Button onClick={toggleLock}>
            {locked ? <LockOpen className="size-4" /> : <Lock className="size-4" />}
            {locked ? '모둠 확정 풀기' : '모둠 확정'}
          </Button>
          {!wordsLoading && !enoughWords && <span className="text-sm font-bold text-brick-600">게임 설정에서 낱말을 2쌍 이상 골라 주세요.</span>}
          <Button variant="primary" size="lg" disabled={wordsLoading || !enoughWords} onClick={start} loading={starting}>
            <Play className="size-5" /> 게임 시작
          </Button>
        </div>
      </Panel>

      <Panel className="overflow-hidden">
        <div className="border-b border-line px-4 py-3 font-bold">학생 목록</div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-sand/80 text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2">번호</th>
                <th className="px-4 py-2">이름</th>
                <th className="px-4 py-2">모둠</th>
                <th className="px-4 py-2">접속</th>
                <th className="px-4 py-2">준비</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {active.map(([uid, m]) => (
                <tr key={uid} className="border-t border-line">
                  <td className="px-4 py-2 tabular-nums">{m.number}</td>
                  <td className="px-4 py-2 font-semibold">{m.name}</td>
                  <td className="px-4 py-2">{m.groupId && groups[m.groupId] ? groups[m.groupId].name : <span className="text-muted">미배정</span>}</td>
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-1.5">
                      <Dot on={isOnline(uid)} /> {isOnline(uid) ? '접속 중' : '끊김'}
                    </span>
                  </td>
                  <td className="px-4 py-2">{m.ready ? <Badge tone="green">준비 완료</Badge> : <span className="text-muted">-</span>}</td>
                  <td className="px-4 py-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => kick(uid)}>
                      <UserX className="size-4" /> 내보내기
                    </Button>
                  </td>
                </tr>
              ))}
              {active.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    아직 참여한 학생이 없어요. QR코드나 참여 코드를 화면에 띄워 주세요.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
      {selected && (
        <button onClick={() => setSelected(null)} className="fixed bottom-24 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper shadow-lift">
          <X className="size-4" /> {members[selected]?.name} 선택 취소
        </button>
      )}
    </div>
  );
}

export function DuplicateRequests({ roomId, members, presence }: { roomId: string; members: Record<string, Member>; presence: Record<string, Presence> }) {
  const toast = useToast();
  const pending = Object.entries(members).filter(([, m]) => m.status === 'pending');
  if (!pending.length) return null;
  const act = async (uid: string, decision: 'approve' | 'reject') => {
    try {
      await rpc('resolveDuplicate', { roomId, uid, decision });
      toast(decision === 'approve' ? '새 기기로 이어서 참여하도록 승인했어요.' : '접속 요청을 거절했어요.', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <div className="flex flex-col gap-2">
      {pending.map(([uid, m]) => {
        const old = m.dupOf ? members[m.dupOf] : null;
        const oldOnline = m.dupOf ? !!presence[m.dupOf]?.online : false;
        return (
          <div key={uid} className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-tang-200 bg-tang-50 px-4 py-3">
            <AlertTriangle className="size-5 text-tang-600" />
            <div className="min-w-0 flex-1 text-[15px]">
              <b>
                {m.number}번 {m.name}
              </b>{' '}
              학생이 새 기기로 접속하려고 해요.{' '}
              <span className="text-ink-soft">
                이미 접속한 {m.number}번 {old?.name ?? ''}: {old ? (oldOnline ? '접속 중' : '연결 끊김') : '없음'}
              </span>
            </div>
            <Button size="sm" variant="success" onClick={() => act(uid, 'approve')}>
              재접속 승인(기존 기기 대신)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => act(uid, 'reject')}>
              거절
            </Button>
          </div>
        );
      })}
    </div>
  );
}
