import { useState, type ReactNode } from 'react';
import type { GamePub, Presence, RoomWord } from '../../../shared/types';
import { useServerNow } from '../../lib/hooks';
import { GameBoard } from './GameBoard';
import { RpsStage } from './RpsStage';
import { ResultView } from './ResultView';
import { ReviewQuiz } from './ReviewQuiz';

/** 게임 단계(가위바위보 → 카드 놀이 → 결과/복습)에 맞는 화면을 고른다. 학생 화면과 교사 관전 화면이 함께 쓴다. */
export function GameView({
  roomId,
  groupId,
  game,
  myUid,
  presence,
  words,
  showRanking,
  waitingOthers,
  spectator,
  topRight,
}: {
  roomId: string;
  groupId: string;
  game: GamePub;
  myUid: string | null;
  presence: Record<string, Presence> | null;
  words: Record<string, RoomWord> | null;
  showRanking: boolean;
  waitingOthers: boolean;
  spectator?: boolean;
  topRight?: ReactNode;
}) {
  const now = useServerNow(250);
  const eff = game.paused && game.pausedAt ? game.pausedAt : now;
  const [review, setReview] = useState(false);

  if (game.phase === 'rps' || (game.phase === 'playing' && game.rps?.last?.outcome === 'decided' && eff < game.rps.openAt)) {
    return <RpsStage roomId={roomId} groupId={groupId} game={game} myUid={myUid} spectator={spectator} />;
  }
  if (game.phase === 'finished' && game.final && eff >= (game.endedAt ?? 0)) {
    if (review && !spectator) {
      const missed = myUid ? Object.keys(game.final.stats[myUid]?.missed ?? {}) : [];
      return <ReviewQuiz words={words} focus={missed} onClose={() => setReview(false)} />;
    }
    return (
      <ResultView
        game={game}
        myUid={spectator ? null : myUid}
        words={words}
        showRanking={spectator ? true : showRanking}
        waitingOthers={waitingOthers}
        onReview={spectator ? undefined : () => setReview(true)}
      />
    );
  }
  return <GameBoard roomId={roomId} groupId={groupId} game={game} myUid={myUid} presence={presence} spectator={spectator} topRight={topRight} />;
}
