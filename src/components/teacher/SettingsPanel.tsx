import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ref, update } from 'firebase/database';
import { BookText } from 'lucide-react';
import { DIFFICULTIES, normalizeSettings, type Difficulty, type GameType, type Room, type RoomSettings } from '../../../shared/types';
import { gameTypeOf } from '../../../shared/games';
import { DIFFICULTY_LABEL } from '../../../shared/words';
import { rpc } from '../../lib/api';
import { db } from '../../lib/firebase';
import { useWordChoices } from '../../lib/useTeacherWords';
import { GamePicker } from './GamePicker';
import { Badge, Button, cx, Field, Panel, Segmented, Stepper, Toggle, useToast } from '../ui';

export function SettingsPanel({ roomId, room }: { roomId: string; room: Room }) {
  const toast = useToast();
  const s = normalizeSettings(room.settings);
  const gameType = gameTypeOf(room.gameType);
  const isBase = gameType === 'base';
  const { words } = useWordChoices(room.ownerUid, gameType);
  const [switching, setSwitching] = useState(false);
  const setGame = async (next: GameType) => {
    setSwitching(true);
    try {
      await rpc('setGame', { roomId, gameType: next });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSwitching(false);
    }
  };
  const set = (patch: Partial<RoomSettings>) =>
    update(ref(db, `rooms/${roomId}/settings`), patch).catch((e) => toast(e.message, 'error'));
  const need = DIFFICULTIES.find((d) => d.id === s.difficulty)!.pairs;
  const selected = s.wordIds && s.wordIds.length ? new Set(s.wordIds) : null;
  const selectedCount = selected ? words.filter((w) => selected.has(w.id)).length : words.length;
  const toggleWord = (id: string) => {
    const cur = selected ? new Set(selected) : new Set(words.map((w) => w.id));
    if (cur.has(id)) cur.delete(id);
    else cur.add(id);
    const all = words.every((w) => cur.has(w.id));
    set({ wordIds: all ? null : cur.size ? [...cur] : ['__none__'] });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel className="p-5">
        <h2 className="mb-1 text-lg font-bold">게임 설정</h2>
        <p className="mb-3 text-sm text-muted">{room.status === 'lobby' ? '바꾼 설정은 바로 저장돼요.' : '바꾼 설정은 다음 게임부터 적용돼요.'}</p>
        <div className="divide-y divide-line">
          <div className="py-3">
            <div className="mb-2 text-[15px] font-semibold">놀이</div>
            <GamePicker value={gameType} onChange={setGame} disabled={switching} />
          </div>
          <div className="py-3">
            <div className="mb-2 text-[15px] font-semibold">난이도</div>
            <div className="grid grid-cols-4 gap-2">
              {DIFFICULTIES.map((d) => (
                <button
                  key={d.id}
                  onClick={() => set({ difficulty: d.id as Difficulty })}
                  className={cx(
                    'rounded-xl border-2 px-2 py-2.5 text-center transition',
                    s.difficulty === d.id ? 'border-ink bg-ink text-paper' : 'border-line bg-paper hover:bg-sand/50',
                  )}
                >
                  <div className="font-bold">{d.label}</div>
                  <div className={cx('text-xs', s.difficulty === d.id ? 'text-paper/75' : 'text-muted')}>
                    {d.pairs}쌍 · {d.pairs * 2}장
                  </div>
                </button>
              ))}
            </div>
            {isBase && (
              <p className="mt-2 text-xs text-muted">
                쉬움·보통은 ‘바뀌지 않는 부분 + -다’가 그대로 통하는 낱말만, 어려움·도전은 ‘걷다 → 걸어서’처럼 모양이 바뀌는 낱말도 나와요.
              </p>
            )}
          </div>
          <Field label="순서 정하기" hint="가위바위보 승자가 첫 번째, 나머지는 무작위">
            <Segmented
              value={s.orderMode}
              onChange={(v) => set({ orderMode: v })}
              options={[
                { value: 'rps', label: '가위바위보' },
                { value: 'random', label: '무작위' },
              ]}
            />
          </Field>
          <Field label="차례당 제한 시간" hint="시간이 지나면 다음 친구에게 차례가 넘어가요">
            <div className="flex items-center gap-3">
              {s.timeLimitOn && <Stepper value={s.turnSeconds} min={10} max={120} step={5} suffix="초" onChange={(v) => set({ turnSeconds: v })} />}
              <Toggle checked={s.timeLimitOn} onChange={(v) => set({ timeLimitOn: v })} />
            </div>
          </Field>
          <Field label="시작 전 카드 미리 보기" hint="모든 카드를 잠깐 보여 준 뒤 뒤집어요">
            <div className="flex items-center gap-3">
              {s.previewOn && <Stepper value={s.previewSeconds} min={3} max={30} suffix="초" onChange={(v) => set({ previewSeconds: v })} />}
              <Toggle checked={s.previewOn} onChange={(v) => set({ previewOn: v })} />
            </div>
          </Field>
          <Field label="정답을 맞히면 한 번 더" hint="끄면 정답 여부와 관계없이 다음 친구 차례 (교과서 규칙)">
            <Toggle checked={s.bonusTurn} onChange={(v) => set({ bonusTurn: v })} />
          </Field>
          <Field label="효과음">
            <Toggle checked={s.soundOn} onChange={(v) => set({ soundOn: v })} />
          </Field>
          <Field label="결과 순위 공개" hint="끄면 학생 화면에 순위와 우승자를 보여 주지 않아요">
            <Toggle checked={s.showRanking} onChange={(v) => set({ showRanking: v })} />
          </Field>
        </div>
      </Panel>

      <Panel className="flex flex-col p-5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">이번 게임에 쓸 낱말</h2>
          <Link to={`/teacher/words${isBase ? '?game=base' : ''}`}>
            <Button size="sm">
              <BookText className="size-4" /> 낱말 관리
            </Button>
          </Link>
        </div>
        <p className={cx('mb-3 text-sm', selectedCount < need ? 'font-semibold text-tang-700' : 'text-muted')}>
          {selectedCount}쌍 선택 · {DIFFICULTIES.find((d) => d.id === s.difficulty)!.label} 난이도는 {need}쌍이 필요해요.
          {selectedCount < 2 && ' 시작하려면 2쌍 이상 골라 주세요.'}
          {selectedCount >= 2 && selectedCount < need && ` 고른 ${selectedCount}쌍으로만 게임을 해요.`}
          {selectedCount > need && ' 고른 낱말 중에서 난이도에 맞게 골라 써요.'}
        </p>
        <div className="mb-2 flex gap-2">
          <Button size="sm" onClick={() => set({ wordIds: null })}>
            모두 선택
          </Button>
          <Button size="sm" variant="ghost" onClick={() => set({ wordIds: ['__none__'] })}>
            모두 해제
          </Button>
        </div>
        <div className={cx('grid grid-cols-1 content-start gap-1.5 overflow-auto sm:grid-cols-2', isBase ? 'max-h-[44rem]' : 'flex-1')}>
          {words.map((w) => {
            const on = !selected || selected.has(w.id);
            return (
              <button
                key={w.id}
                onClick={() => toggleWord(w.id)}
                className={cx(
                  'flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition',
                  on ? 'border-sky-200 bg-white' : 'border-line bg-sand/40 opacity-60',
                )}
              >
                <span className={cx('flex size-5 shrink-0 items-center justify-center rounded border-2 text-xs', on ? 'border-sky-500 bg-sky-500 text-white' : 'border-line')}>
                  {on ? '✓' : ''}
                </span>
                {isBase ? (
                  <span className="min-w-0">
                    <span className="block font-bold text-plum-700">{w.to}</span>
                    <span className="block text-xs text-muted">{w.from}</span>
                  </span>
                ) : (
                  <>
                    <span className="font-bold text-sky-700">{w.from}</span>
                    <span className="text-muted">→</span>
                    <span className="font-bold text-tang-700">{w.to}</span>
                  </>
                )}
                <Badge className="ml-auto shrink-0">{DIFFICULTY_LABEL[w.difficulty]}</Badge>
              </button>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}
