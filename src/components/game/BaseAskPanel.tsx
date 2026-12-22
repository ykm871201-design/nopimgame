import { useState } from 'react';
import { motion } from 'framer-motion';
import type { BaseAsk, Turn } from '../../../shared/types';
import { cx } from '../ui';

/**
 * 기본형 놀이: 기본형이 같은 두 장을 찾은 뒤 기본형을 고르는 판.
 * 차례가 아닌 친구에게도 같은 보기를 보여 주어 함께 생각하게 한다. (고를 수는 없음)
 */
export function BaseAskPanel({
  turn,
  ask,
  name,
  mine,
  disabled,
  onAnswer,
}: {
  turn: Turn;
  ask: BaseAsk;
  name: string;
  mine: boolean;
  disabled: boolean;
  onAnswer: (choice: string) => Promise<unknown>;
}) {
  const [sent, setSent] = useState<string | null>(null);
  const choose = (choice: string) => {
    if (sent) return;
    setSent(choice);
    onAnswer(choice).catch(() => setSent(null));
  };
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto rounded-2xl bg-ivory/80 p-2 backdrop-blur-[2px]"
    >
      <motion.section
        data-testid="base-ask"
        aria-label="기본형 고르기"
        initial={{ scale: 0.95, y: 10 }}
        animate={{ scale: 1, y: 0 }}
        className="base-ask my-auto w-full max-w-xl rounded-2xl border-2 border-plum-500 bg-paper p-4 text-center shadow-lift sm:p-6"
      >
        <div className="flex items-center justify-center gap-2 sm:gap-3">
          {[turn.L!.word, turn.R!.word].map((w) => (
            <b key={w} className="rounded-xl border-2 border-plum-500 bg-plum-50 px-3 py-1.5 text-xl text-plum-700 sm:px-5 sm:py-2 sm:text-2xl">
              {w}
            </b>
          ))}
        </div>
        <h3 className="mt-3 text-lg font-extrabold sm:text-xl">
          {mine ? '두 낱말의 기본형은 무엇일까?' : `${name} 친구가 기본형을 고르고 있어요`}
        </h3>
        <p className="mt-1 text-sm font-semibold text-muted">
          {ask.changed ? '모양이 바뀌는 낱말이에요. ‘-고’를 붙여 말해 보고, ‘-고’ 자리에 ‘-다’를 넣어 봐요.' : '형태가 바뀌지 않는 부분에 ‘-다’를 붙여 봐요.'}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:gap-3">
          {ask.options.map((o) => (
            <button
              key={o}
              type="button"
              disabled={!mine || disabled || !!sent}
              onClick={() => choose(o)}
              className={cx(
                'min-h-13 rounded-xl border-2 px-2 text-xl font-extrabold transition sm:min-h-16 sm:text-2xl',
                sent === o ? 'border-plum-500 bg-plum-500 text-white' : 'border-plum-200 bg-white text-plum-700',
                mine && !sent && 'hover:border-plum-500 hover:bg-plum-50',
                !mine && 'opacity-80',
              )}
            >
              {o}
            </button>
          ))}
        </div>
      </motion.section>
    </motion.div>
  );
}
