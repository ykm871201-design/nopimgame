import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pause, Timer, WifiOff } from 'lucide-react';
import { TIMING, slotKey, type GamePub, type Pick, type Presence, type Side } from '../../../shared/types';
import { rpc, newReqId } from '../../lib/api';
import { useServerNow, usePrevious } from '../../lib/hooks';
import { sfx } from '../../lib/sound';
import { cx, Dot, useToast } from '../ui';
import { BaseAskPanel } from './BaseAskPanel';
import { MemoryCard, cardFront, type CardState, type DeckTone } from './MemoryCard';
import { useFitGrid } from './useFitGrid';

interface Props {
  roomId: string;
  groupId: string;
  game: GamePub;
  myUid: string | null;
  presence: Record<string, Presence> | null;
  spectator?: boolean;
  topRight?: ReactNode;
}

interface Flight {
  id: string;
  tone: DeckTone;
  tilt: number;
  word: string;
  from: DOMRect;
  to: DOMRect;
}

const nameOf = (g: GamePub, uid?: string | null) => (uid && g.players[uid]?.name) || '친구';

/** 받침 유무에 따라 알맞은 조사를 붙인다. (활용형 카드: '막으면과', '막고와') */
const josa = (word: string, withFinal: string, without: string) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return word + (c >= 0 && c <= 11171 && c % 28 ? withFinal : without);
};

/** 받침 유무에 따라 '이/가' */
export const iGa = (name: string) => {
  const c = name.charCodeAt(name.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return `${name}(이)가`;
  return (c - 0xac00) % 28 ? `${name}이` : `${name}가`;
};
export const euiName = (name: string) => `${name}의`;

export function GameBoard({ roomId, groupId, game, myUid, presence, spectator, topRight }: Props) {
  const toast = useToast();
  const now = useServerNow(100);
  const eff = game.paused && game.pausedAt ? game.pausedAt : now;
  const single = game.gameType === 'base'; // 기본형 놀이: 카드가 한 더미
  const turn = game.turn;
  const claimed = game.claimed || {};
  const reveal = game.reveal && eff < game.reveal.hideAt ? game.reveal : null;
  const flyStart = reveal?.ok ? reveal.hideAt - TIMING.matchShowMs + 800 : 0;
  const inIntro = game.phase === 'playing' && eff < game.introUntil;
  const inPreview = !inIntro && !!game.preview && eff < game.previewUntil;
  const iAmPlayer = !!myUid && !!game.players[myUid] && !game.removed?.[myUid];
  const myTurn = !spectator && iAmPlayer && game.phase === 'playing' && turn?.uid === myUid && !inIntro && !inPreview;
  const unlocked = eff >= game.lockUntil;
  const [pending, setPending] = useState<{ side: Side; slot: number } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [nudgeSide, setNudgeSide] = useState<Side | null>(null);
  const ask = turn?.ask && !inIntro ? turn.ask : null;
  const canPick = myTurn && !game.paused && unlocked && !pending && !ask;

  // 응답(새 버전)이 오면 선택 대기 해제
  useEffect(() => setPending(null), [game.v]);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 2200);
    return () => clearTimeout(t);
  }, [hint]);

  // 뒤집힐 때 글자가 갑자기 사라지지 않도록 마지막으로 보인 낱말을 기억
  const lastWord = useRef<Record<string, string>>({});

  // 카드 자리와 뒤집은 카드 잇기: 한 더미에서는 첫 번째·두 번째 카드가 모두 같은 더미에 있다.
  const hits = (picks: { L?: Pick | null; R?: Pick | null } | null | undefined, side: Side, slot: number) =>
    single ? [picks?.L, picks?.R].find((p) => p?.slot === slot) : picks?.[side]?.slot === slot ? picks[side] : undefined;

  const cardInfo = (side: Side, slot: number): { state: CardState; word: string | null; by?: string | null } => {
    const k = slotKey(side, slot);
    const c = claimed[k];
    if (c) {
      if (reveal?.ok && hits(reveal, side, slot) && eff < flyStart) return { state: 'match', word: c.word };
      return { state: 'empty', word: null, by: nameOf(game, c.by) };
    }
    if (inPreview && game.preview) return { state: 'up', word: game.preview[side][slot] };
    const missed = reveal && !reveal.ok ? hits(reveal, side, slot) : null;
    if (missed) return { state: 'miss', word: missed.word };
    const pk = hits(turn, side, slot);
    if (pk && !inIntro) return { state: 'up', word: pk.word };
    return { state: 'down', word: lastWord.current[k] ?? null };
  };

  const pick = (side: Side, slot: number) => {
    if (!canPick) return;
    if (!single && turn?.[side]) {
      setNudgeSide(side === 'L' ? 'R' : 'L');
      setTimeout(() => setNudgeSide(null), 600);
      setHint(side === 'L' ? '이번에는 주황색 카드에서 한 장을 골라 봐!' : '이번에는 파란색 카드에서 한 장을 골라 봐!');
      return;
    }
    setPending({ side, slot });
    sfx.flip();
    rpc('flip', { roomId, groupId, side, slot, instance: game.instance, expectedV: game.v, reqId: newReqId() }).catch((e) => {
      setPending(null);
      toast(e.message, 'error');
    });
  };

  const answer = (choice: string) =>
    rpc('answer', { roomId, groupId, choice, instance: game.instance, expectedV: game.v, reqId: newReqId() }).catch((e) => {
      toast(e.message, 'error');
      throw e;
    });

  // ── 효과음 ──
  const pickSig = `${turn?.uid}|${turn?.L?.slot ?? ''}|${turn?.R?.slot ?? ''}`;
  const prevSig = usePrevious(pickSig);
  const prevReveal = usePrevious(game.reveal?.id);
  const prevTurnUid = usePrevious(turn?.uid);
  useEffect(() => {
    if (prevSig !== undefined && prevSig !== pickSig && turn && turn.uid !== myUid && (turn.L || turn.R)) sfx.flip();
  }, [pickSig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const r = game.reveal;
    if (!r || prevReveal === undefined || prevReveal === r.id) return;
    if (r.by !== myUid) sfx.flip();
    setTimeout(() => (r.ok ? sfx.match() : sfx.miss()), 250);
  }, [game.reveal?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!spectator && turn?.uid === myUid && prevTurnUid !== undefined && prevTurnUid !== myUid) {
      const d = Math.max(0, game.lockUntil - now);
      const t = setTimeout(() => sfx.myTurn(), d);
      return () => clearTimeout(t);
    }
  }, [turn?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── 정답 카드가 점수판으로 날아가는 애니메이션 ──
  const slotRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const playerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  useEffect(() => {
    if (turn?.uid) playerRefs.current[turn.uid]?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [turn?.uid]);
  const [flights, setFlights] = useState<Flight[]>([]);
  useEffect(() => {
    const r = game.reveal;
    if (!r?.ok) return;
    const start = r.hideAt - TIMING.matchShowMs + 800;
    const delay = start - now;
    if (delay < -500) return;
    const t = setTimeout(
      () => {
        const target = playerRefs.current[r.by]?.getBoundingClientRect();
        if (!target) return;
        const items: Flight[] = [];
        for (const side of ['L', 'R'] as Side[]) {
          const el = slotRefs.current[slotKey(single ? 'L' : side, r[side].slot)];
          const tone = single ? 'plum' : side === 'L' ? 'blue' : 'orange';
          if (el) items.push({ id: `${r.id}${side}`, tone, tilt: side === 'L' ? -8 : 8, word: r[side].word, from: el.getBoundingClientRect(), to: target });
        }
        setFlights((f) => [...f, ...items]);
        setTimeout(() => setFlights((f) => f.filter((x) => !items.includes(x))), 1000);
      },
      Math.max(0, delay),
    );
    return () => clearTimeout(t);
  }, [game.reveal?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── 안내 문구 ──
  const recentEvent = game.event && now - game.event.at < 2600 ? game.event : null;
  const message = useMemo(() => {
    if (game.paused) return { text: '선생님이 게임을 잠시 멈췄어요. 잠깐 기다려 줘!', tone: 'dark' as const };
    if (game.phase === 'finished') return { text: '모든 카드를 찾았어요!', tone: 'green' as const };
    if (inIntro) return { text: '곧 시작해요. 순서를 확인해 봐!', tone: 'neutral' as const };
    if (inPreview)
      return {
        text: `카드 위치를 잘 기억해 봐! ${Math.ceil((game.previewUntil - eff) / 1000)}초 뒤에 카드를 뒤집어요.`,
        tone: 'neutral' as const,
      };
    if (reveal) {
      const mine = reveal.by === myUid;
      const who = nameOf(game, reveal.by);
      if (single && reveal.choice) {
        return reveal.ok
          ? { text: `${mine ? '정답이야!' : `${iGa(who)} 맞혔어!`} ${reveal.L.word}, ${reveal.R.word}의 기본형은 ‘${reveal.choice}’`, tone: 'green' as const }
          : { text: `‘${reveal.choice}’는 기본형이 아니야. 카드 위치를 기억해 두자!`, tone: 'neutral' as const };
      }
      if (single) return { text: `${reveal.L.word}, ${josa(reveal.R.word, '은', '는')} 기본형이 달라. 카드 위치를 기억해 두자!`, tone: 'neutral' as const };
      if (reveal.ok) return { text: mine ? '알맞은 높임말을 찾았어!' : `${iGa(who)} 알맞은 짝을 찾았어!`, tone: 'green' as const };
      return {
        text: mine ? '괜찮아! 다음 기회를 기다려 봐.' : '짝이 아니었어. 어떤 카드였는지 기억해 두자!',
        tone: 'neutral' as const,
      };
    }
    if (recentEvent && (recentEvent.type === 'timeout' || recentEvent.type === 'skip' || recentEvent.type === 'offline-skip')) {
      const who = nameOf(game, recentEvent.uid);
      const why = recentEvent.type === 'timeout' ? '시간이 다 되어' : recentEvent.type === 'skip' ? '선생님이' : '연결이 끊겨';
      return { text: `${who} 차례를 ${why} 다음 친구에게 넘겼어요.`, tone: 'neutral' as const };
    }
    if (!turn) return { text: '', tone: 'neutral' as const };
    if (ask) {
      return myTurn
        ? { text: '짝을 찾았어! 이제 기본형을 골라 봐.', tone: 'blue' as const }
        : { text: `${iGa(nameOf(game, turn.uid))} 짝을 찾았어! 기본형을 함께 생각해 봐.`, tone: 'neutral' as const };
    }
    if (spectator) return { text: `${euiName(nameOf(game, turn.uid))} 차례예요.`, tone: 'neutral' as const };
    if (myTurn) {
      if (single) return { text: turn.L ? `${josa(turn.L.word, '과', '와')} 기본형이 같은 카드를 찾아봐!` : '내 차례야! 카드를 골라 봐.', tone: 'blue' as const };
      const step = turn.L && !turn.R ? ' 이제 주황색 카드를 골라 봐.' : turn.R && !turn.L ? ' 이제 파란색 카드를 골라 봐.' : '';
      return { text: `내 차례야! 카드를 골라 봐.${step}`, tone: 'blue' as const };
    }
    return { text: `친구의 차례야! 카드 위치를 잘 기억해 봐.`, tone: 'neutral' as const };
  }, [game, eff, inIntro, inPreview, reveal, recentEvent, turn, myTurn, myUid, spectator, single, ask]);

  const total = game.pairCount * 2;
  const claimedCount = Object.keys(claimed).length;
  const remainingCards = total - claimedCount;
  const myScore = myUid ? game.scores?.[myUid] ?? 0 : 0;
  const showTimer = game.phase === 'playing' && turn?.deadline && !inIntro && !inPreview;
  const timeLeft = showTimer ? Math.max(0, (turn!.deadline! - Math.max(eff, turn!.startedAt)) / 1000) : 0;
  const timeFrac = showTimer && game.timeLimit ? Math.min(1, timeLeft / game.timeLimit) : 0;
  const order = game.order?.length ? game.order : Object.keys(game.players);

  return (
    <div className="game-surface paper-bg flex h-full min-h-0 flex-col">
      {/* 상단 정보 */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-paper/90 px-4 py-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-ink px-2.5 py-1 text-sm font-bold text-paper">{game.groupName}</span>
          {myUid && game.players[myUid] && <span className="text-[15px] font-bold">{game.players[myUid].name}</span>}
          {spectator && <span className="text-sm font-semibold text-muted">관전 중</span>}
        </div>
        <div className="flex flex-1 items-center gap-3">
          <div className="h-2.5 min-w-20 max-w-64 flex-1 overflow-hidden rounded-full bg-sand">
            <motion.div
              className="h-full rounded-full bg-leaf-500"
              animate={{ width: `${(claimedCount / Math.max(1, total)) * 100}%` }}
              transition={{ type: 'spring', stiffness: 120, damping: 20 }}
            />
          </div>
          <span className="whitespace-nowrap text-sm font-semibold text-ink-soft">
            남은 카드 <b className="tabular-nums text-ink">{remainingCards}</b>장
          </span>
        </div>
        {!spectator && iAmPlayer && (
          <div className="flex items-center gap-1.5 text-sm font-semibold text-ink-soft">
            내 점수 <span className="rounded-md bg-leaf-50 px-2 py-0.5 text-base font-extrabold tabular-nums text-leaf-600">{myScore}</span>
          </div>
        )}
        {topRight}
      </header>

      {/* 안내 문구 + 제한 시간 */}
      <div className="relative shrink-0 px-3 pt-2">
        <div
          className={cx(
            'turn-message relative flex min-h-12 items-center justify-center overflow-hidden rounded-xl border px-4 py-2 text-center text-[17px] font-bold transition-colors',
            message.tone === 'blue' && 'border-sky-500 bg-sky-500 text-white',
            message.tone === 'green' && 'border-leaf-500/30 bg-leaf-50 text-leaf-600',
            message.tone === 'dark' && 'border-ink bg-ink text-paper',
            message.tone === 'neutral' && 'border-line bg-paper text-ink-soft',
          )}
        >
          {game.paused && <Pause className="mr-2 size-5" />}
          <AnimatePresence mode="wait">
            <motion.span key={inPreview ? 'preview' : message.text} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
              {hint ?? message.text}
            </motion.span>
          </AnimatePresence>
          {showTimer && (
            <span
              className={cx(
                'ml-2 flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-sm font-bold tabular-nums',
                timeLeft <= 5 ? 'bg-white text-brick-600' : ['blue', 'dark'].includes(message.tone) ? 'bg-white/15 text-white' : 'bg-sand text-ink',
              )}
            >
              <Timer className="size-4" />
              {Math.ceil(timeLeft)}
            </span>
          )}
          {showTimer && (
            <span
              className={cx('absolute bottom-0 left-0 h-1 transition-[width] duration-200 ease-linear', timeLeft <= 5 ? 'bg-brick-500' : 'bg-tang-500')}
              style={{ width: `${timeFrac * 100}%` }}
            />
          )}
        </div>
      </div>

      {/* 카드 영역 + 친구 점수 */}
      <div className="play-field flex min-h-0 flex-1 gap-3 p-3 portrait:flex-col">
        <div className={cx('card-pair relative grid min-h-0 min-w-0 flex-1 gap-3', single ? 'single grid-cols-1' : 'grid-cols-2')}>
          {(single ? SINGLE_DECK : TWO_DECKS).map(({ side, tone, label }) => (
            <CardPanel
              key={side}
              side={side}
              tone={tone}
              label={label}
              count={single ? game.pairCount * 2 : game.pairCount}
              info={cardInfo}
              canPick={canPick}
              active={myTurn && !ask && (single || !turn?.[side])}
              pending={pending}
              onPick={pick}
              slotRefs={slotRefs}
              lastWord={lastWord}
              nudge={nudgeSide === side}
            />
          ))}
          <AnimatePresence>
            {ask && turn && eff >= ask.openAt && (
              <BaseAskPanel
                key={turn.startedAt}
                turn={turn}
                ask={ask}
                name={nameOf(game, turn.uid)}
                mine={myTurn}
                disabled={game.paused}
                onAnswer={answer}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>{inIntro && <OrderIntro game={game} myUid={myUid} />}</AnimatePresence>
        </div>

        <aside className="players flex shrink-0 gap-2 overflow-auto no-scrollbar landscape:w-48 landscape:flex-col xl:landscape:w-56 portrait:flex-row">
          {order.map((uid, i) => {
            const isTurn = turn?.uid === uid && game.phase === 'playing' && !inIntro;
            const removed = !!game.removed?.[uid];
            const online = presence ? presence[uid]?.online !== false : true;
            return (
              <motion.div
                layout
                key={uid}
                className={cx(
                  'relative flex shrink-0 min-w-36 items-center gap-2 rounded-xl border-2 bg-paper px-3 py-2 shadow-sm transition-colors',
                  isTurn ? 'border-sky-500 bg-sky-50 pulse-ring' : 'border-transparent',
                  removed && 'opacity-40',
                )}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-sand text-xs font-bold text-ink-soft">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[15px] font-bold">{game.players[uid]?.name}</span>
                    {uid === myUid && <span className="rounded bg-ink px-1 text-[10px] font-bold text-paper">나</span>}
                  </div>
                  <div className="flex items-center gap-1 text-xs text-muted">
                    <Dot on={online} />
                    {removed ? '제외됨' : isTurn ? '차례' : online ? '' : '연결 끊김'}
                  </div>
                </div>
                <div
                  ref={(el) => {
                    playerRefs.current[uid] = el;
                  }}
                  className="flex h-9 min-w-9 items-center justify-center rounded-lg bg-leaf-50 px-2 text-lg font-extrabold tabular-nums text-leaf-600"
                >
                  <motion.span key={game.scores?.[uid] ?? 0} initial={{ scale: 1.5 }} animate={{ scale: 1 }}>
                    {game.scores?.[uid] ?? 0}
                  </motion.span>
                </div>
              </motion.div>
            );
          })}
        </aside>
      </div>

      {/* 날아가는 카드 */}
      <div className="pointer-events-none fixed inset-0 z-40">
        {flights.map((f) => (
          <motion.div
            key={f.id}
            initial={{ left: f.from.left, top: f.from.top, width: f.from.width, height: f.from.height, opacity: 1, rotate: 0 }}
            animate={{
              left: f.to.left + f.to.width / 2 - f.from.width * 0.15,
              top: f.to.top + f.to.height / 2 - f.from.height * 0.15,
              width: f.from.width * 0.3,
              height: f.from.height * 0.3,
              opacity: 0.2,
              rotate: f.tilt,
            }}
            transition={{ duration: 0.75, ease: [0.4, 0, 0.2, 1] }}
            className={cx(
              'absolute flex items-center justify-center overflow-hidden rounded-xl border-2 font-extrabold shadow-lift',
              cardFront(f.tone),
            )}
          >
            <span className="truncate px-1 text-sm">{f.word}</span>
          </motion.div>
        ))}
      </div>

      {game.paused && (
        <div className="pointer-events-none fixed inset-0 z-30 bg-ink/10" aria-hidden />
      )}
      {!spectator && iAmPlayer && presence && myUid && presence[myUid]?.online === false && (
        <div className="fixed left-1/2 top-3 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-brick-600 px-4 py-2 text-sm font-semibold text-white shadow-lift">
          <WifiOff className="size-4" /> 연결을 다시 시도하는 중…
        </div>
      )}
    </div>
  );
}

const TWO_DECKS: { side: Side; tone: DeckTone; label: string }[] = [
  { side: 'L', tone: 'blue', label: '본래의 낱말' },
  { side: 'R', tone: 'orange', label: '높임의 뜻이 있는 낱말' },
];
const SINGLE_DECK: typeof TWO_DECKS = [{ side: 'L', tone: 'plum', label: '기본형이 같은 낱말 두 장을 찾아요' }];

const DECK_STYLE: Record<DeckTone, { box: string; active: string; dot: string; title: string }> = {
  blue: { box: 'border-sky-200 bg-sky-50/60', active: 'border-sky-500 ring-2 ring-sky-500/25', dot: 'bg-sky-500', title: 'text-sky-700' },
  orange: { box: 'border-tang-200 bg-tang-50/60', active: 'border-tang-500 ring-2 ring-tang-500/25', dot: 'bg-tang-500', title: 'text-tang-700' },
  plum: { box: 'border-plum-200 bg-plum-50/60', active: 'border-plum-500 ring-2 ring-plum-500/25', dot: 'bg-plum-500', title: 'text-plum-700' },
};

function CardPanel({
  side,
  tone,
  label,
  count,
  info,
  canPick,
  active,
  pending,
  onPick,
  slotRefs,
  lastWord,
  nudge,
}: {
  side: Side;
  tone: DeckTone;
  label: string;
  count: number;
  info: (side: Side, slot: number) => { state: CardState; word: string | null; by?: string | null };
  canPick: boolean;
  active: boolean;
  pending: { side: Side; slot: number } | null;
  onPick: (side: Side, slot: number) => void;
  slotRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  lastWord: React.MutableRefObject<Record<string, string>>;
  nudge: boolean;
}) {
  const { ref, cols, w, h, gap } = useFitGrid(count);
  const style = DECK_STYLE[tone];
  return (
    <section
      className={cx(
        'deck flex min-h-0 min-w-0 flex-col rounded-2xl border p-2.5 transition-colors sm:p-3',
        style.box,
        active && style.active,
        nudge && 'nudge',
      )}
    >
      <div className="deck-title mb-2 flex items-center gap-2">
        <span className={cx('size-3 rounded-sm shrink-0', style.dot)} />
        <h3 className={cx('text-sm font-extrabold sm:text-base', style.title)}>{label}</h3>
      </div>
      <div ref={ref} className="flex min-h-0 flex-1 items-center justify-center">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, ${w}px)`, gap }}>
          {Array.from({ length: count }, (_, slot) => {
            const k = slotKey(side, slot);
            const c = info(side, slot);
            if (c.word && c.state !== 'down') lastWord.current[k] = c.word;
            return (
              <MemoryCard
                key={k}
                ref={(el) => {
                  slotRefs.current[k] = el;
                }}
                tone={tone}
                word={c.word}
                state={c.state}
                width={w}
                height={h}
                clickable={canPick && c.state === 'down'}
                pending={pending?.side === side && pending.slot === slot}
                onPick={() => onPick(side, slot)}
                claimedBy={c.by}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}

function OrderIntro({ game, myUid }: { game: GamePub; myUid: string | null }) {
  const last = game.rps?.last;
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto rounded-2xl bg-ivory/85 backdrop-blur-sm"
    >
      <motion.div initial={{ scale: 0.95, y: 10 }} animate={{ scale: 1, y: 0 }} className="my-auto w-full max-w-sm rounded-2xl border border-line bg-paper p-6 shadow-lift">
        <p className="text-sm font-semibold text-muted">{last?.outcome === 'decided' ? '가위바위보 결과로 정한 순서' : '무작위로 정한 순서'}</p>
        <h3 className="mb-4 text-xl font-extrabold">이 순서대로 카드를 골라요</h3>
        <ol className="space-y-2">
          {game.order.map((uid, i) => (
            <motion.li
              key={uid}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.15 * i }}
              className={cx('flex items-center gap-3 rounded-xl px-3 py-2', i === 0 ? 'bg-sky-50' : 'bg-sand/50')}
            >
              <span className={cx('flex size-7 items-center justify-center rounded-full text-sm font-bold', i === 0 ? 'bg-sky-500 text-white' : 'bg-paper text-ink-soft')}>
                {i + 1}
              </span>
              <span className="text-lg font-bold">{game.players[uid]?.name}</span>
              {uid === myUid && <span className="text-sm font-semibold text-muted">(나)</span>}
            </motion.li>
          ))}
        </ol>
      </motion.div>
    </motion.div>
  );
}
