// 효과음: 파일 없이 Web Audio로 짧고 부드러운 소리를 만든다.
let ctx: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(on: boolean) {
  enabled = on;
}

function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

/** 첫 터치 때 오디오를 깨워 둔다 (iPad Safari 정책) */
export function unlockAudio() {
  ac();
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.12) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + start;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

export const sfx = {
  flip() {
    if (enabled) tone(520, 0, 0.08, 'triangle', 0.08);
  },
  match() {
    if (!enabled) return;
    tone(660, 0, 0.14, 'sine');
    tone(880, 0.1, 0.2, 'sine');
  },
  miss() {
    if (!enabled) return;
    tone(392, 0, 0.16, 'sine', 0.07);
    tone(330, 0.12, 0.22, 'sine', 0.06);
  },
  myTurn() {
    if (!enabled) return;
    tone(740, 0, 0.12, 'sine', 0.09);
    tone(988, 0.09, 0.16, 'sine', 0.08);
  },
  tick() {
    if (enabled) tone(1000, 0, 0.05, 'square', 0.03);
  },
  win() {
    if (!enabled) return;
    [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.22, 'triangle', 0.09));
  },
};
