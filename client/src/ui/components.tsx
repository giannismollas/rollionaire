import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleCheck, CircleAlert, Copy, Info, X } from 'lucide-react';
import { BRAND, colorHex } from '@shared/brand';
import { useThumb } from '../three/thumbs';
import { useUI } from '../store/ui';
import { initials } from '../lib/format';
import { sfx } from '../lib/audio';

// ---------------------------------------------------------------- brand

/**
 * A document-unique id for SVG <defs>. Shared ids break as soon as the first copy sits inside a
 * display:none subtree (e.g. a hidden mobile header): every other copy then paints nothing.
 */
export function useSvgId(prefix: string): string {
  return prefix + useId().replace(/[^\w-]/g, '');
}

export function DieMark({ size = 34, tilt = -10 }: { size?: number; tilt?: number }) {
  const gid = useSvgId('dm');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ flex: 'none' }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E0FF7A" />
          <stop offset="1" stopColor="#9BE01A" />
        </linearGradient>
      </defs>
      <g transform={`rotate(${tilt} 32 32)`}>
        <rect x="6" y="6" width="52" height="52" rx="15" fill={`url(#${gid})`} />
        <rect x="6" y="6" width="52" height="52" rx="15" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="2" />
        <g fill="#14112A">
          <circle cx="21" cy="21" r="5" />
          <circle cx="43" cy="21" r="5" />
          <circle cx="32" cy="32" r="5" />
          <circle cx="21" cy="43" r="5" />
          <circle cx="43" cy="43" r="5" />
        </g>
      </g>
    </svg>
  );
}

export function Logo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const px = { sm: 26, md: 34, lg: 52, xl: 72 }[size];
  return (
    <div className={`logo logo-${size}`}>
      <DieMark size={px} />
      <span className="logo-word">{BRAND.name}</span>
    </div>
  );
}

export function GemIcon({ size = 18 }: { size?: number }) {
  const gid = useSvgId('gem');
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none' }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8CF6FF" />
          <stop offset="0.5" stopColor="#B57BFF" />
          <stop offset="1" stopColor="#FF4FB8" />
        </linearGradient>
      </defs>
      <path d="M6.5 3h11l4.5 6-10 12L2 9z" fill={`url(#${gid})`} />
      <path d="M2 9h20M8.5 3 12 9l3.5-6M12 9v12M6.5 3 8 9M17.5 3 16 9" stroke="rgba(255,255,255,.55)" strokeWidth="1" fill="none" />
    </svg>
  );
}

export function Gems({ amount, size = 18 }: { amount: number; size?: number }) {
  return (
    <span className="gem-amount">
      <GemIcon size={size} />
      {amount.toLocaleString('en-US')}
    </span>
  );
}

// ---------------------------------------------------------------- avatars & tokens

export function TokenImg({ token, color, size = 48, className = '' }: { token: string; color?: string; size?: number; className?: string }) {
  const url = useThumb('token', token, color);
  return (
    <span className={`token-img ${className}`} style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="token-img-ph" />}
    </span>
  );
}

export function DiceImg({ skin, size = 64 }: { skin: string; size?: number }) {
  const url = useThumb('dice', skin);
  return (
    <span className="token-img" style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="token-img-ph" />}
    </span>
  );
}

export function Avatar({ name, color, token, size = 'md' }: { name: string; color: string; token?: string; size?: 'sm' | 'md' | 'lg' }) {
  const hex = color.startsWith('#') ? color : colorHex(color);
  const url = useThumb('token', token, hex);
  return (
    <span className={`avatar avatar-${size}`} style={{ ['--c' as string]: hex }}>
      {token && url ? <img src={url} alt="" draggable={false} /> : initials(name)}
    </span>
  );
}

// ---------------------------------------------------------------- inputs

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange(v: boolean): void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className="switch"
      data-on={on}
      disabled={disabled}
      onClick={() => {
        sfx('click');
        onChange(!on);
      }}
    />
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange(v: T): void;
  disabled?: boolean;
}) {
  return (
    <div className="segmented" role="group">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => {
            if (o.value !== value) {
              sfx('click');
              onChange(o.value);
            }
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- modal

export function Modal({
  children,
  onClose,
  wide,
  title,
  icon,
  className = '',
}: {
  children: ReactNode;
  onClose?: () => void;
  wide?: boolean;
  title?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <motion.div
      className="overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <motion.div
        className={`modal ${wide ? 'modal-wide' : ''} ${className}`}
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
      >
        {onClose && (
          <button className="btn btn-ghost icon-btn modal-close" onClick={onClose} aria-label="Close">
            <X />
          </button>
        )}
        {title && (
          <div className="modal-head">
            {icon}
            <h2>{title}</h2>
          </div>
        )}
        {children}
      </motion.div>
    </motion.div>
  );
}

// ---------------------------------------------------------------- toasts

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  const dismiss = useUI((s) => s.dismissToast);
  return (
    <div className="toasts" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            className={`toast ${t.kind}`}
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            <span className="toast-icon">{t.kind === 'success' ? <CircleCheck /> : t.kind === 'error' ? <CircleAlert /> : <Info />}</span>
            <span className="grow">{t.text}</span>
            {t.action && (
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button className="btn btn-ghost icon-btn btn-sm" onClick={() => dismiss(t.id)} aria-label="Dismiss">
              <X />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------- misc

/** Re-render on an interval (for countdowns). */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useHotkey(key: string, handler: () => void, enabled = true, opts: { repeat?: boolean } = {}): void {
  const ref = useRef(handler);
  ref.current = handler;
  const allowRepeat = opts.repeat ?? true;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key.toLowerCase() === key.toLowerCase() || e.code === key) {
        e.preventDefault();
        if (e.repeat && !allowRepeat) return;
        ref.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, enabled, allowRepeat]);
}

export function Ring({ progress, size = 44, stroke = 4, color = 'var(--lime)', children }: { progress: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,.12)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.max(0, Math.min(1, progress)))}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="ring-label">{children}</span>
    </span>
  );
}

// ---------------------------------------------------------------- sharing

/** Copy to the clipboard; if the browser refuses, show the text so it can be copied by hand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    useUI.getState().toast('info', text);
    return false;
  }
}

export const canShare = (): boolean => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/** Native share sheet where available (phones), otherwise copy. Returns true if it was copied. */
export async function shareOrCopy(data: { title: string; text: string; url: string }): Promise<boolean> {
  if (canShare()) {
    try {
      await navigator.share(data);
      return false;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
    }
  }
  return copyText(data.url);
}

/** A player ID as a copyable chip: "#K7Q2XM ⧉". */
export function PlayerId({ id, size = 'md', className = '' }: { id: string; size?: 'sm' | 'md'; className?: string }) {
  const [copied, setCopied] = useState(false);
  if (!id) return null;
  const text = `#${id}`;
  return (
    <button
      type="button"
      className={`pid pid-${size} ${copied ? 'copied' : ''} ${className}`}
      title="Copy player ID"
      aria-label={`Player ID ${text}. Copy`}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          sfx('pop');
          window.setTimeout(() => setCopied(false), 1400);
        }
      }}
    >
      <span className="pid-value">{text}</span>
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </button>
  );
}
