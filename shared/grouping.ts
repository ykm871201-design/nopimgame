// 무작위 모둠 편성 (교사 화면에서 실행)
export interface GroupPlan {
  count: number;
  sizes: number[];
  warning: string | null;
}

/** 학생 수와 설정(모둠 수 또는 모둠당 인원)으로 모둠 수를 정하고 인원을 최대한 균등하게 나눈다. */
export function planGroups(students: number, groupSize: number, groupCount: number): GroupPlan {
  if (students <= 0) return { count: 0, sizes: [], warning: null };
  let count = groupCount > 0 ? groupCount : Math.ceil(students / groupSize);
  let warning: string | null = null;
  const minCount = Math.ceil(students / 6);
  if (count < minCount) {
    warning = `한 모둠이 6명을 넘지 않도록 ${minCount}개 모둠으로 나눴어요.`;
    count = minCount;
  }
  if (count > students) count = students;
  const base = Math.floor(students / count);
  const extra = students % count;
  const sizes = Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
  if (!warning && sizes.some((s) => s < 2)) warning = '2명보다 적은 모둠이 있어요.';
  return { count, sizes, warning };
}

export function shuffled<T>(arr: T[], rnd: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** uid 목록을 모둠 수에 맞게 나눈다. 반환: 모둠 인덱스별 uid 배열 */
export function assignRandom(uids: string[], plan: GroupPlan, rnd: () => number = Math.random): string[][] {
  const s = shuffled(uids, rnd);
  const out: string[][] = [];
  let k = 0;
  for (const size of plan.sizes) {
    out.push(s.slice(k, k + size));
    k += size;
  }
  return out;
}
