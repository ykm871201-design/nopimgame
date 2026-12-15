import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, RotateCcw, X } from 'lucide-react';
import type { RoomWord } from '../../../shared/types';
import { DEFAULT_WORDS } from '../../../shared/words';
import { shuffled } from '../../../shared/grouping';
import { sfx } from '../../lib/sound';
import { Button, cx, Panel } from '../ui';

interface Q {
  id: string;
  plain: string;
  answer: string;
  example: string;
  options: string[];
}

/** 복습 활동: 본래의 낱말을 보고 알맞은 높임의 뜻이 있는 낱말 고르기 (기기 안에서만 동작, 서버 요청 없음) */
export function ReviewQuiz({
  words,
  focus,
  onClose,
}: {
  words: Record<string, RoomWord> | null;
  focus: string[];
  onClose: () => void;
}) {
  const [seed, setSeed] = useState(0);
  const questions = useMemo<Q[]>(() => {
    const pool: { id: string; w: RoomWord }[] = words
      ? Object.entries(words).map(([id, w]) => ({ id, w }))
      : DEFAULT_WORDS.map((w) => ({ id: w.id, w }));
    const allHon = Array.from(new Set([...pool.map((p) => p.w.honorific), ...DEFAULT_WORDS.map((w) => w.honorific)]));
    const focusSet = new Set(focus);
    const ordered = [...shuffled(pool.filter((p) => focusSet.has(p.id))), ...shuffled(pool.filter((p) => !focusSet.has(p.id)))];
    return ordered.slice(0, Math.min(8, ordered.length)).map(({ id, w }) => {
      const wrong = shuffled(allHon.filter((h) => h !== w.honorific)).slice(0, 3);
      const fallback = DEFAULT_WORDS.find((d) => d.plain === w.plain)?.example ?? '';
      return { id, plain: w.plain, answer: w.honorific, example: w.example || fallback, options: shuffled([w.honorific, ...wrong]) };
    });
  }, [words, focus, seed]); // eslint-disable-line react-hooks/exhaustive-deps

  const [i, setI] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const q = questions[i];
  const done = i >= questions.length;

  const choose = (o: string) => {
    if (chosen) return;
    setChosen(o);
    if (o === q.answer) {
      setScore((s) => s + 1);
      sfx.match();
    } else sfx.miss();
  };
  const next = () => {
    setChosen(null);
    setI((x) => x + 1);
  };
  const restart = () => {
    setSeed((s) => s + 1);
    setI(0);
    setScore(0);
    setChosen(null);
  };

  return (
    <div className="paper-bg flex h-full flex-col overflow-y-auto">
      <header className="flex items-center gap-3 border-b border-line bg-paper px-4 py-2.5">
        <Button variant="ghost" size="sm" onClick={onClose}>
          <ArrowLeft className="size-4" /> 결과로
        </Button>
        <h1 className="font-bold">높임말 복습 퀴즈</h1>
        {!done && (
          <span className="ml-auto text-sm font-semibold text-muted">
            {i + 1} / {questions.length}
          </span>
        )}
      </header>
      <div className="quiz-stage flex flex-1 items-center justify-center p-4">
        <AnimatePresence mode="wait">
          {done ? (
            <motion.div key="done" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <Panel className="flex w-full max-w-md flex-col items-center gap-4 p-8 text-center">
                <p className="text-sm font-semibold text-muted">복습 결과</p>
                <p className="text-5xl font-extrabold text-leaf-600">
                  {score} <span className="text-2xl text-muted">/ {questions.length}</span>
                </p>
                <p className="text-ink-soft">{score === questions.length ? '모두 맞혔어요! 높임말 박사네요.' : '틀린 낱말을 한 번 더 살펴봐요.'}</p>
                <div className="flex gap-2">
                  <Button onClick={restart}>
                    <RotateCcw className="size-4" /> 다시 하기
                  </Button>
                  <Button variant="primary" onClick={onClose}>
                    마치기
                  </Button>
                </div>
              </Panel>
            </motion.div>
          ) : (
            <motion.div data-testid="question" key={q.id + i} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="w-full max-w-2xl">
              <Panel className="p-6 sm:p-8">
                <p className="text-center text-sm font-semibold text-muted">이 낱말을 높여 말하면?</p>
                <div className="mx-auto my-5 flex min-h-24 w-fit min-w-36 max-w-full px-5 py-2 break-all items-center justify-center rounded-2xl border-2 border-sky-500 bg-sky-50 text-4xl font-extrabold text-sky-700 shadow-card">
                  {q.plain}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {q.options.map((o) => {
                    const right = chosen && o === q.answer;
                    const wrong = chosen === o && o !== q.answer;
                    return (
                      <button
                        key={o}
                        onClick={() => choose(o)}
                        disabled={!!chosen}
                        className={cx(
                          'quiz-answer flex min-h-16 break-all items-center justify-center gap-2 rounded-2xl border-2 text-2xl font-extrabold shadow-sm transition',
                          right ? 'border-leaf-500 bg-leaf-50 text-leaf-600' : wrong ? 'border-brick-500/60 bg-brick-50 text-brick-600' : 'border-tang-200 bg-tang-50 text-tang-700 hover:border-tang-500',
                          chosen && !right && !wrong && 'opacity-75',
                        )}
                      >
                        {right && <Check className="size-6" />}
                        {wrong && <X className="size-6" />}
                        {o}
                      </button>
                    );
                  })}
                </div>
                {chosen && (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-5 rounded-xl bg-sand/60 p-4 text-center">
                    <p className="font-bold">
                      {chosen === q.answer ? '정답이에요!' : `알맞은 높임말은 '${q.answer}'예요.`}
                    </p>
                    {q.example && <p className="mt-1 text-ink-soft">예) {q.example}</p>}
                    <Button variant="primary" className="mt-3" onClick={next}>
                      {i + 1 < questions.length ? '다음 문제' : '결과 보기'}
                    </Button>
                  </motion.div>
                )}
              </Panel>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
