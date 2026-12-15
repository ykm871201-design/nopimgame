import { memo, forwardRef } from 'react';
import { Check, Compass, Sun } from 'lucide-react';
import { cx } from '../ui';
import type { Side } from '../../../shared/types';

export type CardState = 'down' | 'up' | 'match' | 'miss' | 'empty';

interface Props {
  side: Side;
  word: string | null;
  state: CardState;
  width: number;
  height: number;
  clickable: boolean;
  pending: boolean;
  onPick: () => void;
  claimedBy?: string | null;
}

/** 기억 놀이 카드 한 장. 뒷면은 같은 색 영역에서 모두 같은 모양이라 뒷면만으로는 구분할 수 없다. */
export const MemoryCard = memo(
  forwardRef<HTMLDivElement, Props>(function MemoryCard(
    { side, word, state, width, height, clickable, pending, onPick, claimedBy },
    ref,
  ) {
    const blue = side === 'L';
    const faceUp = state === 'up' || state === 'match' || state === 'miss';
    const length = word?.length || 2;
    let fontSize = 0;
    for (let lines = 1; lines <= Math.min(4, length); lines++) {
      const widthLimit = (width - 12) / Math.ceil(length / lines);
      const heightLimit = (height - 6) / (1.2 * lines);
      fontSize = Math.max(fontSize, Math.floor(Math.min(36, widthLimit, heightLimit)));
      if (fontSize >= 19 || (length <= 4 && fontSize >= 14)) break;
    }
    const Symbol = blue ? Compass : Sun;

    if (state === 'empty') {
      return (
        <div
          ref={ref}
          style={{ width, height }}
          className={cx(
            'flex flex-col items-center justify-center rounded-xl border-2 border-dashed',
            blue ? 'border-sky-200 bg-sky-50/50 text-sky-500/60' : 'border-tang-200 bg-tang-50/50 text-tang-500/60',
          )}
          aria-label="획득한 카드 자리"
        >
          <Check className="size-5" strokeWidth={2.5} />
          {claimedBy && height > 56 && <span className="mt-0.5 max-w-[90%] truncate text-xs font-semibold">{claimedBy}</span>}
        </div>
      );
    }

    return (
      <div ref={ref} className="flip" style={{ width, height }}>
        <button
          type="button"
          disabled={!clickable}
          onClick={onPick}
          aria-label={faceUp ? word ?? '' : blue ? '본래의 낱말 카드' : '높임의 뜻이 있는 낱말 카드'}
          className={cx(
            'flip-inner block rounded-xl outline-none transition-[transform,translate] duration-200',
            faceUp && 'is-up',
            clickable && !faceUp && 'hover:-translate-y-0.5 active:translate-y-0',
            pending && '-translate-y-1',
          )}
        >
          {/* 뒷면 */}
          <span
            className={cx(
              'face flex items-center justify-center overflow-hidden rounded-xl shadow-card',
              blue ? 'card-back-blue' : 'card-back-orange',
              clickable && 'ring-2 ring-white/0 hover:ring-white/60',
              pending && 'ring-4 ring-white/80',
            )}
          >
            <span className="absolute inset-[7px] rounded-lg border-2 border-white/35" />
            <Symbol aria-hidden size={Math.min(54, height * 0.46)} strokeWidth={1.8} className="text-white/90" />
          </span>
          {/* 앞면 */}
          <span
            className={cx(
              'face face-front flex items-center justify-center rounded-xl border-2 px-1 shadow-card',
              blue ? 'border-sky-500 bg-sky-50 text-sky-700' : 'border-tang-500 bg-tang-50 text-tang-700',
              state === 'match' && 'border-leaf-500 ring-4 ring-leaf-500/30',
              state === 'miss' && 'opacity-95',
            )}
          >
            <span className="card-word font-extrabold leading-tight tracking-tight" style={{ fontSize }}>
              {word}
            </span>
            {state === 'match' && width > 100 && height > 65 && (
              <span className="absolute right-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-leaf-500 text-white">
                <Check className="size-3.5" strokeWidth={3} />
              </span>
            )}
          </span>
        </button>
      </div>
    );
  }),
);
