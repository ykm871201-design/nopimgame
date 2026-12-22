import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, Download, Trash2 } from 'lucide-react';
import type { GroupResult, Room, RoomWord } from '../../../shared/types';
import { GAMES, gameTypeOf, pairText } from '../../../shared/games';
import { rpc } from '../../lib/api';
import { downloadCsv } from '../../lib/csv';
import { useLive } from '../../lib/hooks';
import { Badge, Button, cx, Panel, Segmented, useConfirm, useToast } from '../ui';

type Results = Record<string, Record<string, GroupResult>>; // r1 -> groupId -> result

export function ResultsPanel({ roomId, room }: { roomId: string; room: Room }) {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const results = useLive<Results>(`results/${roomId}`);
  const history = useLive<Record<string, Record<string, RoomWord>>>(`roundWords/${roomId}`);
  const rounds = Object.keys(results.data || {}).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)));
  const [pick, setPick] = useState<string | null>(null);
  const round = pick && rounds.includes(pick) ? pick : rounds[0];
  const data = round ? results.data![round] : null;
  const isBase = Object.values(data || {}).some((g) => g.gameType === 'base');

  const wordOf = useMemo(() => (id: string, r = round): Pick<RoomWord, 'plain' | 'honorific' | 'base'> =>
    history.data?.[r]?.[id] ?? { plain: '원문 미보관', honorific: id }, [history.data, round]);

  const confused = useMemo(() => {
    const count: Record<string, number> = {};
    for (const g of Object.values(data || {}))
      for (const p of Object.values(g.players || {})) for (const [id, n] of Object.entries(p.missed || {})) count[id] = (count[id] || 0) + n;
    return Object.entries(count).sort((a, b) => b[1] - a[1]);
  }, [data]);
  const maxMiss = confused[0]?.[1] ?? 1;

  const exportCsv = () => {
    const rows: (string | number)[][] = [['회차', '모둠', '번호', '이름', '점수', '순위', '시도 횟수', '정답 횟수', '찾은 낱말', '헷갈린 낱말', '종료 방식', '놀이']];
    const text = (id: string, r: string) => {
      const w = wordOf(id, r);
      return w.base ? `${w.base}(${w.plain}, ${w.honorific})` : `${w.plain}-${w.honorific}`;
    };
    for (const r of rounds.slice().reverse()) {
      for (const g of Object.values(results.data![r]).sort((a, b) => a.groupName.localeCompare(b.groupName, 'ko', { numeric: true }))) {
        for (const p of Object.values(g.players || {}).sort((a, b) => a.number - b.number)) {
          rows.push([
            r.slice(1),
            g.groupName,
            p.number,
            p.name,
            p.score,
            p.rank,
            p.tries,
            p.correct,
            (p.found || []).map((id) => text(id, r)).join(' / '),
            Object.keys(p.missed || {})
              .map((id) => text(id, r))
              .join(' / '),
            g.endedBy === 'complete' ? '완료' : '강제 종료',
            GAMES[gameTypeOf(g.gameType)].label,
          ]);
        }
      }
    }
    const d = new Date();
    downloadCsv(`${GAMES[gameTypeOf(room.gameType)].title.replaceAll(' ', '')}_${room.title}_${d.getMonth() + 1}월${d.getDate()}일.csv`, rows);
  };

  const removeRoom = async () => {
    const ok = await confirm({
      title: '수업을 마치고 방을 삭제할까요?',
      body: '학생 이름·번호, 게임 기록과 결과가 모두 삭제돼요. 필요하면 먼저 CSV로 내려받아 주세요.',
      ok: '방 삭제',
      danger: true,
    });
    if (!ok) return;
    try {
      await rpc('deleteRoom', { roomId });
      toast('방과 학생 데이터를 삭제했어요.', 'success');
      nav('/teacher', { replace: true });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel className="flex flex-wrap items-center gap-3 p-3">
        {rounds.length > 1 && (
          <Segmented value={round ?? ''} onChange={setPick} options={rounds.map((r) => ({ value: r, label: `${r.slice(1)}번째 판` }))} />
        )}
        <div className="ml-auto flex gap-2">
          <Button onClick={exportCsv} disabled={!rounds.length || history.loading || !!history.error}>
            <Download className="size-4" /> CSV 내려받기
          </Button>
          <Button variant="danger" onClick={removeRoom}>
            <Trash2 className="size-4" /> 수업 종료 · 방 삭제
          </Button>
        </div>
      </Panel>

      {history.error && <Panel className="p-4 text-brick-600">회차별 낱말을 읽지 못했어요. 연결 상태와 Firebase 규칙을 확인해 주세요.</Panel>}
      {!data ? (
        <Panel className="p-10 text-center text-muted">아직 끝난 게임이 없어요. 모둠 게임이 끝나면 여기에 결과가 모여요.</Panel>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
          <div className="grid gap-3 md:grid-cols-2">
            {Object.entries(data)
              .sort((a, b) => a[1].groupName.localeCompare(b[1].groupName, 'ko', { numeric: true }))
              .map(([gid, g]) => {
                const ps = Object.values(g.players || {}).sort((a, b) => a.rank - b.rank || a.number - b.number);
                const top = ps[0]?.score ?? 0;
                const winners = ps.filter((p) => p.score === top && top > 0);
                return (
                  <Panel key={gid} className="p-4">
                    <div className="mb-2 flex items-center gap-2">
                      <h3 className="text-lg font-extrabold">{g.groupName}</h3>
                      <Badge tone={g.endedBy === 'complete' ? 'green' : 'neutral'}>{g.endedBy === 'complete' ? '완료' : '강제 종료'}</Badge>
                      {winners.length > 1 && <Badge tone="orange">공동 우승</Badge>}
                    </div>
                    <ul className="space-y-1.5">
                      {ps.map((p) => {
                        const win = p.score === top && top > 0;
                        return (
                          <li key={p.number + p.name} className={cx('flex items-center gap-2 rounded-lg px-2.5 py-1.5', win ? 'bg-tang-50' : 'bg-sand/40')}>
                            <span className="flex w-6 justify-center text-sm font-bold">{win ? <Crown className="size-4 text-tang-600" /> : p.rank}</span>
                            <span className="font-semibold">
                              {p.number}번 {p.name}
                            </span>
                            <span className="ml-auto text-xs text-muted">
                              {p.correct}/{p.tries}번 성공
                            </span>
                            <span className="w-8 text-right text-lg font-extrabold tabular-nums text-leaf-600">{p.score}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </Panel>
                );
              })}
          </div>
          <Panel className="p-5">
            <h3 className="mb-1 text-lg font-bold">학급 전체에서 헷갈린 낱말</h3>
            <p className="mb-4 text-sm text-muted">{isBase ? '짝이 아닌 카드를 고르거나 기본형을 틀린 횟수예요.' : '짝이 아닌 카드를 고른 횟수예요.'} 수업 정리 때 함께 살펴보세요.</p>
            {confused.length === 0 ? (
              <p className="text-muted">헷갈린 낱말이 없어요.</p>
            ) : (
              <ul className="space-y-2.5">
                {confused.slice(0, 10).map(([id, n]) => (
                  <li key={id}>
                    <div className="mb-1 flex items-baseline justify-between text-sm">
                      <span className="font-bold">
                        {isBase ? (
                          <span className="text-plum-700">{pairText(wordOf(id))}</span>
                        ) : (
                          <>
                            <span className="text-sky-700">{wordOf(id).plain}</span> <span className="text-muted">→</span>{' '}
                            <span className="text-tang-700">{wordOf(id).honorific}</span>
                          </>
                        )}
                      </span>
                      <span className="font-semibold tabular-nums text-ink-soft">{n}번</span>
                    </div>
                    <div className="h-2 rounded-full bg-sand">
                      <div className="h-full rounded-full bg-tang-500" style={{ width: `${(n / maxMiss) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
