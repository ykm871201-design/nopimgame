import { useLayoutEffect, useRef, useState } from 'react';

/** 패널 크기에 맞춰 스크롤 없이 카드가 가장 크게 보이도록 열 수와 카드 크기를 계산 */
export function useFitGrid(count: number, aspect = 1.32, gap = 10) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ cols: 4, w: 100, h: 76, gap });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const calc = () => {
      const W = el.clientWidth;
      const H = el.clientHeight;
      if (!W || !H || !count) return;
      const g = H < 190 ? 4 : W < 360 ? 6 : gap;
      let bestScore = 0;
      let best = { cols: 1, w: 0, h: 0, gap: g };
      for (let cols = 1; cols <= count; cols++) {
        const rows = Math.ceil(count / cols);
        const cw = (W - g * (cols - 1)) / cols;
        const ch = (H - g * (rows - 1)) / rows;
        if (cw < 1 || ch < 1) continue;
        // 빈 칸을 줄이고 좁은 화면에서는 긴 낱말을 위해 카드의 가로 비율을 늘린다.
        const w = Math.floor(Math.min(cw, ch * 2.2));
        const h = Math.floor(Math.min(ch, cw / 0.98));
        const ratioPenalty = Math.abs(Math.log((w / h) / aspect));
        const score = w * h / (1 + ratioPenalty * 0.45);
        if (score > bestScore) {
          bestScore = score;
          best = { cols, w, h, gap: g };
        }
      }
      setFit(best);
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [count, aspect, gap]);
  return { ref, ...fit };
}
