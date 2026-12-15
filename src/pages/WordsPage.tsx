import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ref, remove, set } from 'firebase/database';
import { ArrowLeft, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { DEFAULT_WORDS, DIFFICULTY_LABEL, type WordPair } from '../../shared/words';
import { db } from '../lib/firebase';
import { useAuthUser } from '../lib/hooks';
import { useTeacherWords } from '../lib/useTeacherWords';
import { Badge, Button, FullCenter, Modal, Panel, Segmented, Spinner, TextInput, useConfirm, useToast } from '../components/ui';

const toRecord = (list: WordPair[]) =>
  Object.fromEntries(list.map((w) => [w.id, { plain: w.plain, honorific: w.honorific, example: w.example, difficulty: w.difficulty }]));

export default function WordsPage() {
  const { user, loading } = useAuthUser();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const { words, custom, loading: wl } = useTeacherWords(uid);
  const toast = useToast();
  const confirm = useConfirm();
  const [edit, setEdit] = useState<WordPair | null>(null);

  if (loading) return <FullCenter><Spinner /></FullCenter>;
  if (!uid) return <Navigate to="/teacher" replace />;

  const base = `wordSets/${uid}/main`;
  const ensureCustom = async () => {
    if (!custom) await set(ref(db, base), { name: '내 낱말', words: toRecord(DEFAULT_WORDS) });
  };
  const save = async (w: WordPair) => {
    if (!w.plain.trim() || !w.honorific.trim()) return toast('두 낱말을 모두 입력해 주세요.', 'error');
    const dupe = words.find((x) => x.id !== w.id && (x.plain === w.plain.trim() || x.honorific === w.honorific.trim()));
    if (dupe) return toast(`'${dupe.plain} - ${dupe.honorific}'와 낱말이 겹쳐요.`, 'error');
    try {
      await ensureCustom();
      await set(ref(db, `${base}/words/${w.id}`), {
        plain: w.plain.trim(),
        honorific: w.honorific.trim(),
        example: w.example.trim(),
        difficulty: w.difficulty,
      });
      setEdit(null);
      toast('저장했어요.', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const del = async (w: WordPair) => {
    if (!(await confirm({ title: '낱말을 삭제할까요?', body: `${w.plain} → ${w.honorific}`, ok: '삭제', danger: true }))) return;
    await ensureCustom();
    await remove(ref(db, `${base}/words/${w.id}`));
  };
  const reset = async () => {
    if (!(await confirm({ title: '기본 낱말로 되돌릴까요?', body: '직접 추가하거나 고친 낱말이 모두 사라지고 교과서 기본 낱말 16쌍으로 돌아가요.', ok: '되돌리기', danger: true })))
      return;
    await remove(ref(db, base));
    toast('기본 낱말로 되돌렸어요.', 'success');
  };

  return (
    <div className="paper-bg min-h-full">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-5 py-8">
        <Link to="/teacher" className="flex items-center gap-1 text-sm font-semibold text-muted">
          <ArrowLeft className="size-4" /> 선생님 화면
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold">낱말 관리</h1>
            <p className="text-ink-soft">{custom ? '직접 고친 낱말 목록을 쓰고 있어요.' : '교과서 기본 낱말 16쌍을 쓰고 있어요.'} 방 설정에서 이번 게임에 쓸 낱말을 고를 수 있어요.</p>
          </div>
          <div className="flex gap-2">
            {custom && (
              <Button onClick={reset}>
                <RotateCcw className="size-4" /> 기본 낱말로
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => setEdit({ id: `c${Date.now().toString(36)}`, plain: '', honorific: '', example: '', difficulty: 2 })}
            >
              <Plus className="size-4" /> 낱말 추가
            </Button>
          </div>
        </div>
        <Panel className="divide-y divide-line">
          {wl ? (
            <Spinner />
          ) : (
            words.map((w) => (
              <div key={w.id} className="flex items-center gap-3 px-4 py-3">
                <span className="w-24 rounded-lg bg-sky-50 px-2 py-1 text-center font-bold text-sky-700">{w.plain}</span>
                <span className="w-28 rounded-lg bg-tang-50 px-2 py-1 text-center font-bold text-tang-700">{w.honorific}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-ink-soft">{w.example}</span>
                <Badge>{DIFFICULTY_LABEL[w.difficulty]}</Badge>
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
      </div>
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
            <label className="flex flex-col gap-1">
              <span className="text-sm font-bold text-sky-700">본래의 낱말</span>
              <TextInput maxLength={12} value={edit.plain} onChange={(e) => setEdit({ ...edit, plain: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-bold text-tang-700">높임의 뜻이 있는 낱말</span>
              <TextInput maxLength={12} value={edit.honorific} onChange={(e) => setEdit({ ...edit, honorific: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-bold">예문</span>
              <TextInput maxLength={80} value={edit.example} placeholder="예) 할머니께서 진지를 잡수세요." onChange={(e) => setEdit({ ...edit, example: e.target.value })} />
            </label>
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">난이도</span>
              <Segmented
                value={String(edit.difficulty)}
                onChange={(v) => setEdit({ ...edit, difficulty: Number(v) as 1 | 2 | 3 })}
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
    </div>
  );
}
