import { createContext, useCallback, useContext, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Loader2 } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'blue' | 'orange' | 'success';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-paper hover:bg-ink-soft shadow-[0_2px_0_#000]/30',
  secondary: 'bg-paper text-ink border border-line hover:bg-sand/60 shadow-sm',
  ghost: 'bg-transparent text-ink-soft hover:bg-sand/70',
  danger: 'bg-brick-500 text-white hover:bg-brick-600',
  blue: 'bg-sky-500 text-white hover:bg-sky-600',
  orange: 'bg-tang-700 text-white hover:brightness-95',
  success: 'bg-leaf-600 text-white hover:brightness-95',
};
const SIZES = {
  sm: 'h-9 px-3 text-sm rounded-lg gap-1.5',
  md: 'h-11 px-4 text-[15px] rounded-xl gap-2',
  lg: 'h-14 px-6 text-lg rounded-2xl gap-2.5',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof SIZES; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex select-none items-center justify-center font-semibold transition active:translate-y-px disabled:opacity-45',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Panel({ className, children }: { className?: string; children?: ReactNode }) {
  return <div className={cx('rounded-2xl border border-line bg-paper shadow-panel', className)}>{children}</div>;
}

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: 'neutral' | 'blue' | 'orange' | 'plum' | 'green' | 'red' | 'dark';
  children: ReactNode;
  className?: string;
}) {
  const t = {
    neutral: 'bg-sand text-ink-soft',
    blue: 'bg-sky-100 text-sky-700',
    orange: 'bg-tang-100 text-tang-700',
    plum: 'bg-plum-100 text-plum-700',
    green: 'bg-leaf-50 text-leaf-600',
    red: 'bg-brick-50 text-brick-600',
    dark: 'bg-ink text-paper',
  }[tone];
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', t, className)}>
      {children}
    </span>
  );
}

export function Dot({ on }: { on: boolean }) {
  return (
    <span
      title={on ? '접속 중' : '연결 끊김'}
      className={cx('inline-block size-2.5 shrink-0 rounded-full', on ? 'bg-leaf-500' : 'bg-brick-500/70')}
    />
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-10 text-muted">
      <Loader2 className="size-7 animate-spin" />
      {label && <p className="text-sm">{label}</p>}
    </div>
  );
}

export function FullCenter({ children }: { children: ReactNode }) {
  return <div className="paper-bg flex min-h-full items-center justify-center p-6">{children}</div>;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  wide?: boolean | 'full';
  footer?: ReactNode;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-3 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            initial={{ y: 16, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 10, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className={cx(
              'flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-line bg-paper shadow-lift',
              wide === 'full' ? 'h-full max-w-[1400px]' : wide ? 'max-w-3xl' : 'max-w-md',
            )}
          >
            {title !== undefined && (
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                <h2 className="text-lg font-bold">{title}</h2>
                <button onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-sand" aria-label="닫기">
                  <X className="size-5" />
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-auto p-5">{children}</div>
            {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ───── 확인 대화상자 ─────
interface ConfirmOpts {
  title: string;
  body?: ReactNode;
  ok?: string;
  cancel?: string;
  danger?: boolean;
}
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

// ───── 토스트 알림 ─────
type Toast = { id: number; text: string; tone: 'info' | 'error' | 'success' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function AppProviders({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirm, setConfirm] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const push = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirm({ ...o, resolve })), []);
  const close = (v: boolean) => {
    confirm?.resolve(v);
    setConfirm(null);
  };
  return (
    <ToastCtx.Provider value={push}>
      <ConfirmCtx.Provider value={ask}>
        {children}
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2 px-4">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 10, opacity: 0 }}
                className={cx(
                  'pointer-events-auto max-w-md rounded-xl px-4 py-2.5 text-[15px] font-medium shadow-lift',
                  t.tone === 'error' ? 'bg-brick-600 text-white' : t.tone === 'success' ? 'bg-leaf-600 text-white' : 'bg-ink text-paper',
                )}
              >
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
        <Modal
          open={!!confirm}
          onClose={() => close(false)}
          title={confirm?.title}
          footer={
            <>
              <Button variant="ghost" onClick={() => close(false)}>
                {confirm?.cancel ?? '취소'}
              </Button>
              <Button variant={confirm?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
                {confirm?.ok ?? '확인'}
              </Button>
            </>
          }
        >
          <div className="text-[15px] leading-relaxed text-ink-soft">{confirm?.body}</div>
        </Modal>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="inline-flex flex-wrap rounded-xl bg-sand p-1">
      {options.map((o) => (
        <button
          key={o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cx(
            'min-h-9 rounded-lg px-3 text-sm font-semibold transition',
            value === o.value ? 'bg-paper text-ink shadow-sm' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50',
        checked ? 'bg-leaf-500' : 'bg-sand-dark',
      )}
    >
      <span
        className={cx(
          'absolute top-0.5 size-6 rounded-full bg-white shadow transition-all',
          checked ? 'left-[22px]' : 'left-0.5',
        )}
      />
    </button>
  );
}

export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix,
  disabled,
  format,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  suffix?: string;
  disabled?: boolean;
  format?: (v: number) => string;
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div className="inline-flex items-center rounded-xl border border-line bg-paper">
      <button disabled={disabled || value <= min} onClick={() => set(value - step)} className="h-9 w-9 text-lg font-bold text-muted disabled:opacity-30">
        −
      </button>
      <span className="min-w-14 text-center text-[15px] font-bold tabular-nums">
        {format ? format(value) : value}
        {suffix}
      </span>
      <button disabled={disabled || value >= max} onClick={() => set(value + step)} className="h-9 w-9 text-lg font-bold text-muted disabled:opacity-30">
        +
      </button>
    </div>
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <div className="text-[15px] font-semibold">{label}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx(
        'h-12 w-full rounded-xl border border-line bg-white px-4 text-lg outline-none transition placeholder:text-muted/85 focus:border-sky-500 focus:ring-4 focus:ring-sky-100',
        props.className,
      )}
    />
  );
}
