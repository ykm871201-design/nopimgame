import { useState, type ReactNode } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ref, remove, set } from 'firebase/database';
import { ArrowLeft, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { BASE_FORM_LIMITS, DEFAULT_BASE_WORDS, isRegular, type BaseWord } from '../../shared/baseWords';
import { GAME_LIST, gameTypeOf, pairText } from '../../shared/games';
import { DEFAULT_WORDS, DIFFICULTY_LABEL, type WordPair } from '../../shared/words';
import { db } from '../lib/firebase';
import { useAuthUser } from '../lib/hooks';
import { useTeacherBaseWords, useTeacherWords } from '../lib/useTeacherWords';
import { Badge, Button, FullCenter, Modal, Panel, Segmented, Spinner, TextInput, useConfirm, useToast } from '../components/ui';

export default function WordsPage() {
  const { user, loading } = useAuthUser();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const [params, setParams] = useSearchParams();
  const game = gameTypeOf(params.get('game'));

  if (loading) return <FullCenter><Spinner /></FullCenter>;
  if (!uid) return <Navigate to="/teacher" replace />;

  return (
    <div className="paper-bg min-h-full">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-5 py-8">
        <Link to="/teacher" className="flex items-center gap-1 text-sm font-semibold text-muted">
          <ArrowLeft className="size-4" /> 선생님 화면
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="text-2xl font-extrabold">낱말 관리</h1>
          <Segmented
            value={game}
            onChange={(g) => setParams(g === 'base' ? { game: g } : {}, { replace: true })}
            options={GAME_LIST.map((g) => ({ value: g.id, label: g.label }))}
          />
        </div>
        {game === 'base' ? <BaseWords uid={uid} /> : <HonorificWords uid={uid} />}
      </div>
    </div>
  );
}

function HonorificWords({ uid }: { uid: string }) {
  const live = useTeacherWords(uid);
  return (
    <WordSetEditor<WordPair>
      {...live}
      path={`wordSets/${uid}/main`}
      defaults={DEFAULT_WORDS}
      blank={(id) => ({ id, plain: '', honorific: '', example: '', difficulty: 2 })}
      toRecord={(w) => ({ plain: w.plain.trim(), honorific: w.honorific.trim(), example: w.example.trim(), difficulty: w.difficulty })}
      check={(w, words) => {
        if (!w.plain.trim() || !w.honorific.trim()) return '두 낱말을 모두 입력해 주세요.';
        const dupe = words.find((x) => x.id !== w.id && (x.plain === w.plain.trim() || x.honorific === w.honorific.trim()));
        return dupe ? `'${dupe.plain} - ${dupe.honorific}'와 낱말이 겹쳐요.` : null;
      }}
      describe={pairText}
      row={(w) => (
        <>
          <span className="w-24 rounded-lg bg-sky-50 px-2 py-1 text-center font-bold text-sky-700">{w.plain}</span>
          <span className="w-28 rounded-lg bg-tang-50 px-2 py-1 text-center font-bold text-tang-700">{w.honorific}</span>
        </>
      )}
      fields={(w, change) => (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-bold text-sky-700">본래의 낱말</span>
            <TextInput maxLength={12} value={w.plain} onChange={(e) => change({ plain: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-bold text-tang-700">높임의 뜻이 있는 낱말</span>
            <TextInput maxLength={12} value={w.honorific} onChange={(e) => change({ honorific: e.target.value })} />
          </label>
        </>
      )}
      examplePlaceholder="예) 할머니께서 진지를 잡수세요."
    />
  );
}

/** 입력 칸의 글을 활용형 목록으로 (쉼표나 띄어쓰기로 구분) */
const splitForms = (text: string) => [...new Set(text.split(/[\s,·]+/).filter(Boolean))];

type BaseDraft = BaseWord & { text?: string }; // text = 고치는 중인 활용형 글

function BaseWords({ uid }: { uid: string }) {
  const live = useTeacherBaseWords(uid);
  const formsOf = (w: BaseDraft) => (w.text === undefined ? w.forms : splitForms(w.text));
  return (
    <WordSetEditor<BaseDraft>
      {...live}
      path={`wordSets/${uid}/base`}
      defaults={DEFAULT_BASE_WORDS}
      blank={(id) => ({ id, base: '', forms: [], example: '', difficulty: 2 })}
      toRecord={(w) => ({ base: w.base.trim(), forms: formsOf(w), example: w.example.trim(), difficulty: w.difficulty })}
      check={(w, words) => {
        const base = w.base.trim();
        const forms = formsOf(w);
        const { minForms, maxForms, length } = BASE_FORM_LIMITS;
        if (base.length < 2 || !base.endsWith('다')) return "기본형은 '막다'처럼 '-다'로 끝나야 해요.";
        if (forms.length < minForms || forms.length > maxForms) return `활용형을 ${minForms}~${maxForms}개 입력해 주세요.`;
        if (forms.some((f) => f.length > length)) return `활용형은 ${length}글자까지 쓸 수 있어요.`;
        if (forms.includes(base)) return '활용형 칸에는 기본형이 아닌 낱말을 적어 주세요.';
        if (words.some((x) => x.id !== w.id && x.base === base)) return `'${base}'는 이미 있는 낱말이에요.`;
        return null;
      }}
      describe={(w) => `${w.forms.join(', ')} → ${w.base}`}
      row={(w) => (
        <>
          <span className="w-24 shrink-0 rounded-lg bg-plum-50 px-2 py-1 text-center font-bold text-plum-700">{w.base}</span>
          <span className="w-56 text-sm font-semibold text-ink-soft">{w.forms.join(' · ')}</span>
        </>
      )}
      fields={(w, change) => (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-bold text-plum-700">기본형</span>
            <TextInput maxLength={12} value={w.base} placeholder="예) 막다" onChange={(e) => change({ base: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-bold text-plum-700">활용형 (쉼표로 구분해 2개 이상)</span>
            <TextInput value={w.text ?? w.forms.join(', ')} placeholder="예) 막고, 막으니, 막아서, 막으면" onChange={(e) => change({ text: e.target.value })} />
            <span className="text-xs text-muted">
              판마다 이 가운데 2개를 골라 카드로 써요.
              {formsOf(w).length >= 2 && w.base.trim().length > 1 && !isRegular(w.base.trim(), formsOf(w)) && w.difficulty < 3 &&
                " 앞부분까지 모양이 바뀌는 낱말이라 난이도 '어려움'을 추천해요."}
            </span>
          </label>
        </>
      )}
      examplePlaceholder="예) 커튼으로 햇빛을 막으니 방이 시원해요."
    />
  );
}

interface EditorProps<T> {
  words: T[];
  custom: boolean;
  loading: boolean;
  path: string; // wordSets/{uid}/{낱말 묶음}
  defaults: T[];
  blank: (id: string) => T;
  toRecord: (w: T) => Record<string, unknown>;
  check: (w: T, words: T[]) => string | null; // 저장할 수 없으면 그 까닭
  describe: (w: T) => string;
  row: (w: T) => ReactNode;
  fields: (w: T, change: (patch: Partial<T>) => void) => ReactNode;
  examplePlaceholder: string;
}

const saveError = (e: unknown) =>
  /permission/i.test(String((e as Error).message))
    ? '낱말을 저장할 권한이 없어요. Firebase 규칙(database.rules.json)을 최신으로 게시했는지 확인해 주세요.'
    : (e as Error).message;

/** 낱말 목록 보기·추가·수정·삭제·되돌리기. 두 놀이가 함께 쓴다. */
function WordSetEditor<T extends { id: string; example: string; difficulty: 1 | 2 | 3 }>(props: EditorProps<T>) {
  const { words, custom, loading, path, defaults, blank, toRecord, check, describe, row, fields, examplePlaceholder } = props;
  const toast = useToast();
  const confirm = useConfirm();
  const [edit, setEdit] = useState<T | null>(null);
  const change = (patch: Partial<T>) => setEdit((w) => w && { ...w, ...patch });

  const ensureCustom = async () => {
    if (!custom) await set(ref(db, path), { name: '내 낱말', words: Object.fromEntries(defaults.map((w) => [w.id, toRecord(w)])) });
  };
  const save = async (w: T) => {
    const problem = check(w, words);
    if (problem) return toast(problem, 'error');
    try {
      await ensureCustom();
      await set(ref(db, `${path}/words/${w.id}`), toRecord(w));
      setEdit(null);
      toast('저장했어요.', 'success');
    } catch (e) {
      toast(saveError(e), 'error');
    }
  };
  const del = async (w: T) => {
    if (!(await confirm({ title: '낱말을 삭제할까요?', body: describe(w), ok: '삭제', danger: true }))) return;
    try {
      await ensureCustom();
      await remove(ref(db, `${path}/words/${w.id}`));
    } catch (e) {
      toast(saveError(e), 'error');
    }
  };
  const reset = async () => {
    const ok = await confirm({
      title: '기본 낱말로 되돌릴까요?',
      body: `직접 추가하거나 고친 낱말이 모두 사라지고 기본 낱말 ${defaults.length}쌍으로 돌아가요.`,
      ok: '되돌리기',
      danger: true,
    });
    if (!ok) return;
    try {
      await remove(ref(db, path));
      toast('기본 낱말로 되돌렸어요.', 'success');
    } catch (e) {
      toast(saveError(e), 'error');
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-ink-soft">
          {custom ? `직접 고친 낱말 ${words.length}쌍을 쓰고 있어요.` : `기본 낱말 ${defaults.length}쌍을 쓰고 있어요.`} 방 설정에서 이번 게임에 쓸 낱말을 고를 수 있어요.
        </p>
        <div className="flex gap-2">
          {custom && (
            <Button onClick={reset}>
              <RotateCcw className="size-4" /> 기본 낱말로
            </Button>
          )}
          <Button variant="primary" onClick={() => setEdit(blank(`c${Date.now().toString(36)}`))}>
            <Plus className="size-4" /> 낱말 추가
          </Button>
        </div>
      </div>
      <Panel className="divide-y divide-line">
        {loading ? (
          <Spinner />
        ) : (
          words.map((w) => (
            <div key={w.id} className="flex items-center gap-3 px-4 py-3">
              {row(w)}
              <span className="min-w-0 flex-1 truncate text-sm text-ink-soft">{w.example}</span>
              <Badge className="shrink-0">{DIFFICULTY_LABEL[w.difficulty]}</Badge>
              <Button size="sm" variant="ghost" onClick={() => setEdit(w)} aria-label="수정">
                <Pencil className="size-4" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => del(w)} aria-label="삭제">
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))
        )}
      </Panel>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit && words.some((w) => w.id === edit.id) ? '낱말 고치기' : '낱말 추가'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              취소
            </Button>
            <Button variant="primary" onClick={() => edit && save(edit)}>
              저장
            </Button>
          </>
        }
      >
        {edit && (
          <div className="flex flex-col gap-3">
            {fields(edit, change)}
            <label className="flex flex-col gap-1">
              <span className="text-sm font-bold">예문</span>
              <TextInput maxLength={80} value={edit.example} placeholder={examplePlaceholder} onChange={(e) => change({ example: e.target.value } as Partial<T>)} />
            </label>
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">난이도</span>
              <Segmented
                value={String(edit.difficulty)}
                onChange={(v) => change({ difficulty: Number(v) } as Partial<T>)}
                options={[
                  { value: '1', label: '기본' },
                  { value: '2', label: '보통' },
                  { value: '3', label: '어려움' },
                ]}
              />
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
