import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Hand, HandFist, Scissors, Timer, Pause } from 'lucide-react';
import type { GamePub, RpsChoice } from '../../../shared/types';
import { rpc, newReqId } from '../../lib/api';
import { useServerNow } from '../../lib/hooks';
import { sfx } from '../../lib/sound';
import { cx, useToast } from '../ui';
import { iGa } from './GameBoard';

const CHOICES: { id: RpsChoice; label: string; Icon: typeof Hand }[] = [
  { id: 'scissors', label: '가위', Icon: Scissors },
  { id: 'rock', label: '바위', Icon: HandFist },
  { id: 'paper', label: '보', Icon: Hand },
];
const iconOf = (c: RpsChoice) => CHOICES.find((x) => x.id === c)!;

export function RpsStage({
  roomId,
  groupId,
  game,
  myUid,
  spectator,
}: {
  roomId: string;
  groupId: string;
  game: GamePub;
  myUid: string | null;
  spectator?: boolean;
}) {
  const toast = useToast();
  const now = useServerNow(200);
  const eff = game.paused && game.pausedAt ? game.pausedAt : now;
  const rps = game.rps!;
  const [mine, setMine] = useState<RpsChoice | null>(null);
  const [sending, setSending] = useState(false);
  const showingResult = !!rps.last && eff < rps.openAt;
  const inRound = !!myUid && rps.players.includes(myUid);
  const submitted = !!myUid && !!rps.submitted?.[myUid];
  const left = Math.max(0, Math.ceil((rps.deadline - eff) / 1000));

  useEffect(() => setMine(null), [rps.round]);
  useEffect(() => {
    if (rps.last) sfx.flip();
  }, [rps.last?.winners?.join(), rps.round]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (c: RpsChoice) => {
    if (sending || submitted || game.paused) return;
    setMine(c);
    setSending(true);
    try {
      await rpc('rps', { roomId, groupId, choice: c, instance: game.instance, rpsRound: rps.round, reqId: newReqId() });
    } catch (e) {
      setMine(null);
      toast((e as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  const last = rps.last;
  const resultText = !last
    ? ''
    : last.outcome === 'draw'
      ? '비겼어요! 한 번 더 해요.'
      : last.outcome === 'narrow'
        ? `${last.winners.map((u) => game.players[u]?.name).join(', ')}끼리 한 번 더 해요.`
        : `${iGa(game.players[last.winners[0]]?.name ?? '')} 첫 번째 순서예요!`;

  return (
    <div className="rps-stage paper-bg flex h-full flex-col items-center justify-center gap-6 overflow-y-auto p-5">
      <div className="mt-auto text-center">
        <p className="text-sm font-semibold text-muted">{game.groupName} · 순서 정하기</p>
        <h2 className="mt-1 text-2xl font-extrabold sm:text-3xl">
          {showingResult ? resultText : rps.round > 1 ? `가위바위보 ${rps.round}번째` : '가위바위보로 순서를 정해요'}
        </h2>
      </div>

      {/* 친구들 */}
      <div className="flex flex-wrap justify-center gap-3">
        {Object.keys(game.players)
          .filter((u) => !game.removed?.[u])
          .map((uid) => {
            const playing = (showingResult ? Object.keys(last!.choices) : rps.players).includes(uid);
            const choice = showingResult ? last!.choices[uid] : null;
            const won = showingResult && last!.winners.includes(uid);
            const C = choice ? iconOf(choice) : null;
            return (
              <motion.div
                layout
                key={uid}
                className={cx(
                  'flex w-28 flex-col items-center gap-2 rounded-2xl border-2 bg-paper p-3 shadow-panel sm:w-32',
                  won && last!.outcome !== 'draw' ? 'border-leaf-500' : 'border-transparent',
                  !playing && 'opacity-45',
                )}
              >
                <div
                  className={cx(
                    'flex size-16 items-center justify-center rounded-2xl',
                    C ? 'bg-tang-50 text-tang-600' : rps.submitted?.[uid] ? 'bg-leaf-50 text-leaf-600' : 'bg-sand text-muted',
                  )}
                >
                  <AnimatePresence mode="wait">
                    {C ? (
                      <motion.span key="c" initial={{ rotateY: 90 }} animate={{ rotateY: 0 }} className="flex flex-col items-center">
                        <C.Icon className="size-8" />
                        <span className="text-xs font-bold">{C.label}</span>
                      </motion.span>
                    ) : rps.submitted?.[uid] ? (
                      <Check key="ok" className="size-7" />
                    ) : (
                      <span key="w" className="text-xs font-semibold">{playing ? '고르는 중' : '기다림'}</span>
                    )}
                  </AnimatePresence>
                </div>
                <span className="max-w-full truncate text-[15px] font-bold">
                  {game.players[uid]?.name}
                  {uid === myUid && <span className="ml-1 text-xs text-muted">(나)</span>}
                </span>
                {showingResult && last!.auto?.[uid] && <span className="text-[11px] text-muted">자동 선택</span>}
              </motion.div>
            );
          })}
      </div>

      {/* 선택 버튼 */}
      {!spectator && !showingResult && (
        <div className="mb-auto flex flex-col items-center gap-3">
          {game.paused ? (
            <p className="flex items-center gap-2 font-semibold text-ink-soft">
              <Pause className="size-5" /> 선생님이 잠시 멈췄어요.
            </p>
          ) : inRound ? (
            <>
              <div className="flex gap-3 sm:gap-4">
                {CHOICES.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    aria-label={label} disabled={submitted || sending || eff < rps.openAt || eff >= rps.deadline}
                    onClick={() => choose(id)}
                    className={cx(
                      'flex size-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 bg-paper font-bold shadow-card transition sm:size-28',
                      mine === id ? 'border-tang-500 bg-tang-50 text-tang-700' : 'border-line text-ink-soft hover:border-tang-200',
                      submitted && mine !== id && 'opacity-40',
                    )}
                  >
                    <Icon className={cx('size-10', id === 'scissors' ? 'text-sky-600' : id === 'rock' ? 'text-tang-600' : 'text-leaf-600')} />
                    <span className="text-lg">{label}</span>
                  </button>
                ))}
              </div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-muted">
                <Timer className="size-4" />
                {submitted ? '친구들이 고를 때까지 기다려요. 결과는 모두 고르면 함께 공개돼요.' : `${left}초 안에 골라요. 시간이 지나면 자동으로 골라져요.`}
              </p>
            </>
          ) : (
            <p className="font-semibold text-ink-soft">친구들의 가위바위보를 기다리고 있어요.</p>
          )}
        </div>
      )}
    </div>
  );
}
