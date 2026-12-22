import { BookOpen, Sun } from 'lucide-react';
import { GAME_LIST } from '../../../shared/games';
import type { GameType } from '../../../shared/types';
import { cx } from '../ui';

const LOOK = {
  honorific: { Icon: Sun, on: 'border-tang-500 bg-tang-50 text-tang-700' },
  base: { Icon: BookOpen, on: 'border-plum-500 bg-plum-50 text-plum-700' },
};

/** 어떤 놀이를 할지 고르는 단추 두 개 (방 만들기·게임 설정에서 함께 사용) */
export function GamePicker({ value, onChange, disabled }: { value: GameType; onChange: (g: GameType) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="놀이 고르기" className="grid gap-2 sm:grid-cols-2">
      {GAME_LIST.map((g) => {
        const { Icon, on } = LOOK[g.id];
        const checked = value === g.id;
        return (
          <button
            key={g.id}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={disabled}
            onClick={() => !checked && onChange(g.id)}
            className={cx('flex items-start gap-3 rounded-xl border-2 px-3 py-3 text-left transition', checked ? on : 'border-line bg-paper hover:bg-sand/50')}
          >
            <Icon className="mt-0.5 size-6 shrink-0" />
            <span>
              <span className="block font-extrabold">{g.label}</span>
              <span className="block text-xs font-medium text-ink-soft">{g.summary}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
