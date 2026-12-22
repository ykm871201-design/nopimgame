import { useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { BookOpenCheck, Crown, Trophy } from 'lucide-react';
import { foundPairs } from '../../../shared/engine';
import { GAMES, pairText } from '../../../shared/games';
import type { GamePub, RoomWord } from '../../../shared/types';
import { sfx } from '../../lib/sound';
import { Badge, Button, cx, Panel } from '../ui';

export function ResultView({
  game,
  myUid,
  words,
  showRanking,
  waitingOthers,
  onReview,
}: {
  game: GamePub;
  myUid: string | null;
  words: Record<string, RoomWord> | null;
  showRanking: boolean;
  waitingOthers: boolean;
  onReview?: () => void;
}) {
  const final = game.final!;
  const uids = Object.keys(game.players);
  const winners = final.winners;
  const iWon = !!myUid && winners.includes(myUid);
  useEffect(() => {
    if (iWon && showRanking) sfx.win();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const foundBy = useMemo(() => foundPairs(game), [game]);
  const isBase = game.gameType === 'base';
  const mine = myUid ? final.stats[myUid] : null;
  const myFound = myUid ? foundBy[myUid] ?? [] : [];
  const confused = mine
    ? Object.entries(mine.missed || {})
        .sort((a, b) => b[1] - a[1])
        .map(([id]) => id)
        .filter((id) => words?.[id])
    : [];
  const myRank = final.ranking.find((r) => r.uid === myUid)?.rank;
  const list = showRanking
    ? final.ranking
    : uids.map((u) => ({ uid: u, score: game.scores[u] || 0, rank: 0 })).sort((a, b) => game.players[a.uid].number - game.players[b.uid].number);

  const headline = !showRanking
    ? '놀이가 끝났어요!'
    : winners.length === 0
      ? '놀이가 끝났어요!'
      : winners.length === 1
        ? `${game.players[winners[0]]?.name} 우승!`
        : `공동 우승! ${winners.map((u) => game.players[u]?.name).join(', ')}`;

  return (
    <div className="paper-bg h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 sm:p-6">
        <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-center">
          <p className="text-sm font-semibold text-muted">
            {game.groupName} · {final.endedBy === 'forced' ? '선생님이 놀이를 마쳤어요' : '모든 카드를 찾았어요'}
          </p>
          <h1 className="mt-1 flex items-center justify-center gap-2 text-balance text-2xl font-extrabold sm:text-3xl">
            {showRanking && winners.length > 0 && <Trophy className="size-8 shrink-0 text-tang-500" />}
            {headline}
          </h1>
        </motion.div>

        <div className="grid gap-4 md:grid-cols-[1.1fr_1fr]">
          {myUid && mine && (
            <Panel className="p-5">
              <h2 className="mb-3 text-lg font-bold">나의 결과</h2>
              <div className="mb-4 grid grid-cols-3 gap-2 text-center">
                <Stat label="최종 점수" value={`${game.scores[myUid] ?? 0}점`} strong />
                <Stat label="정답 횟수" value={`${mine.correct}번`} />
                <Stat label={showRanking ? '순위' : '시도'} value={showRanking ? `${myRank}등` : `${mine.tries}번`} />
              </div>
              <h3 className="mb-2 text-sm font-bold text-ink-soft">{GAMES[game.gameType].foundLabel}</h3>
              <div className="mb-4 flex flex-wrap gap-2">
                {myFound.length ? (
                  myFound.map((id) => (
                    <span key={id} className="flex overflow-hidden rounded-lg border border-line text-[15px] font-bold shadow-sm">
                      {isBase ? (
                        <>
                          <span className="bg-paper px-2.5 py-1 text-ink-soft">{words?.[id]?.plain} · {words?.[id]?.honorific}</span>
                          <span className="bg-plum-50 px-2.5 py-1 text-plum-700">{words?.[id]?.base}</span>
                        </>
                      ) : (
                        <>
                          <span className="bg-sky-50 px-2.5 py-1 text-sky-700">{words?.[id]?.plain}</span>
                          <span className="bg-tang-50 px-2.5 py-1 text-tang-700">{words?.[id]?.honorific}</span>
                        </>
                      )}
                    </span>
                  ))
                ) : (
                  <p className="text-sm text-muted">이번에는 찾지 못했어요. 다음 판에 도전해 봐요!</p>
                )}
              </div>
              <h3 className="mb-2 text-sm font-bold text-ink-soft">이번 게임에서 헷갈렸던 낱말</h3>
              {confused.length ? (
                <ul className="space-y-1.5">
                  {confused.slice(0, 5).map((id) => (
                    <li key={id} className="rounded-lg bg-sand/50 px-3 py-2 text-sm">
                      <b>{words?.[id] && pairText(words[id])}</b>
                      {words?.[id]?.example && <span className="ml-2 text-muted">{words[id].example}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">헷갈린 낱말이 없어요. 대단해요!</p>
              )}
            </Panel>
          )}

          <Panel className="p-5">
            <h2 className="mb-3 text-lg font-bold">모둠 친구들의 결과</h2>
            <ul className="space-y-2">
              {list.map((r) => {
                const win = showRanking && winners.includes(r.uid);
                return (
                  <li
                    key={r.uid}
                    className={cx('flex items-center gap-3 rounded-xl border px-3 py-2.5', win ? 'border-tang-200 bg-tang-50' : 'border-line bg-paper')}
                  >
                    {showRanking && (
                      <span className="flex size-8 items-center justify-center rounded-full bg-sand text-sm font-extrabold">
                        {win ? <Crown className="size-4 text-tang-600" /> : r.rank}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-bold">
                        {game.players[r.uid]?.name}
                        {r.uid === myUid && <Badge>나</Badge>}
                        {game.removed?.[r.uid] && <Badge tone="red">제외</Badge>}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted">
                        {(foundBy[r.uid] ?? []).map((id) => words?.[id]?.base ?? words?.[id]?.honorific).filter(Boolean).join(' · ') || '찾은 카드 없음'}
                      </div>
                    </div>
                    <span className="text-xl font-extrabold tabular-nums text-leaf-600">{game.scores[r.uid] ?? 0}</span>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </div>

        {onReview && (
          <Panel className="sticky bottom-2 flex flex-col items-center gap-3 p-3 text-center sm:static sm:flex-row sm:p-5 sm:text-left">
            <BookOpenCheck className="hidden size-9 shrink-0 text-sky-500 sm:block" />
            <div className="hidden flex-1 sm:block">
              <p className="font-bold">{waitingOthers ? `다른 모둠이 끝날 때까지 ${GAMES[game.gameType].label} 복습을 해 볼까요?` : `${GAMES[game.gameType].label} 복습 퀴즈로 한 번 더 익혀 봐요.`}</p>
              <p className="text-sm text-muted">{isBase ? '모양이 바뀐 낱말을 보고 알맞은 기본형을 골라요.' : '본래의 낱말을 보고 알맞은 높임의 뜻이 있는 낱말을 골라요.'}</p>
            </div>
            <Button variant="blue" size="lg" className="w-full sm:w-auto" onClick={onReview}>
              복습 퀴즈 하기
            </Button>
          </Panel>
        )}
        {waitingOthers && <p className="text-center text-sm text-muted">선생님이 결과를 발표할 때까지 기다려 주세요.</p>}
      </div>
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cx('rounded-xl px-2 py-3', strong ? 'bg-leaf-50' : 'bg-sand/60')}>
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className={cx('mt-0.5 text-2xl font-extrabold tabular-nums', strong && 'text-leaf-600')}>{value}</div>
    </div>
  );
}
