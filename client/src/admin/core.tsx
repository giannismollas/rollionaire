import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { AdminMe } from '@shared/admin';
import { toast } from '../store/ui';

// ---------------------------------------------------------------- session
//
// The panel is opened with the access code (POST /api/panel/unlock). The server answers with an
// HttpOnly session cookie, so no secret is ever readable from JavaScript or kept in localStorage.
// Every admin request also sends X-Panel: 1, which the server requires (CSRF protection).

export class PanelError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** fetch for /api/panel and /api/admin: same-origin cookie + the X-Panel header. */
export async function panelFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, credentials: 'same-origin', headers: { 'X-Panel': '1', ...(init.headers ?? {}) } });
  } catch {
    throw new PanelError('Cannot reach the server — check your connection', 0);
  }
  if (res.status === 401 && url.startsWith('/api/admin')) useAdmin.getState().locked();
  return res;
}

async function panelJson<T>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await panelFetch(url, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    headers: opts.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new PanelError(data.error ?? `Request failed (${res.status})`, res.status);
  return data as T;
}

interface AdminSession {
  me: AdminMe | null;
  status: 'loading' | 'locked' | 'ready';
  init(): Promise<void>;
  unlock(code: string): Promise<void>;
  lock(): Promise<void>;
  /** The server said the session is gone (expired, code changed, locked elsewhere). */
  locked(): void;
}

export const useAdmin = create<AdminSession>((set, get) => ({
  me: null,
  status: 'loading',
  async init() {
    try {
      const me = await panelJson<AdminMe>('/api/admin/me');
      set({ me, status: 'ready' });
    } catch {
      set({ me: null, status: 'locked' });
    }
  },
  async unlock(code) {
    await panelJson('/api/panel/unlock', { body: { code } });
    await get().init();
  },
  async lock() {
    await panelJson('/api/panel/lock', { body: {} }).catch(() => {});
    set({ me: null, status: 'locked' });
  },
  locked() {
    if (get().status !== 'locked') set({ me: null, status: 'locked' });
  },
}));

export const isAdmin = () => useAdmin.getState().me?.role === 'admin';

/** Admin API call (/api/admin…); a 401 locks the panel again. */
export function aapi<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  return panelJson<T>(`/api/admin${path}`, opts);
}

/** Run a mutation with toast feedback; returns the result or null on error. */
export async function act<T>(fn: () => Promise<T>, success?: string): Promise<T | null> {
  try {
    const r = await fn();
    if (success) toast('success', success);
    return r;
  } catch (e) {
    toast('error', (e as Error).message);
    return null;
  }
}

export async function uploadFile(file: File, kind: 'model' | 'image'): Promise<string> {
  const res = await panelFetch(`/api/admin/uploads?kind=${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) throw new Error(data.error ?? `Upload failed (${res.status})`);
  return data.url;
}

// ---------------------------------------------------------------- router

export type Route = { page: string; id: string | null };

function parse(): Route {
  const parts = location.pathname.replace(/^\/admin\/?/, '').split('/').filter(Boolean);
  return { page: parts[0] ?? 'dashboard', id: parts[1] ? decodeURIComponent(parts[1]) : null };
}

const useRouteStore = create<{ route: Route }>(() => ({ route: parse() }));
if (typeof window !== 'undefined') window.addEventListener('popstate', () => useRouteStore.setState({ route: parse() }));

export function navigate(page: string, id: string | null = null, replace = false): void {
  const url = `/admin/${page}${id ? `/${encodeURIComponent(id)}` : ''}`;
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  useRouteStore.setState({ route: { page, id } });
}

export const useRoute = () => useRouteStore((s) => s.route);

// ---------------------------------------------------------------- data hook

/** Fetch with "refetch keeps the frame": previous data stays visible (dimmed) while reloading. */
export function useData<T>(path: string | null, deps: unknown[] = [], pollMs = 0): { data: T | null; loading: boolean; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const reload = useCallback(() => {
    if (!path) return;
    const id = ++seq.current;
    setLoading(true);
    aapi<T>(path)
      .then((d) => {
        if (id === seq.current) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => id === seq.current && setError((e as Error).message))
      .finally(() => id === seq.current && setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => {
    reload();
    if (!pollMs) return;
    const t = window.setInterval(reload, pollMs);
    return () => window.clearInterval(t);
  }, [reload, pollMs]);
  return { data, loading, error, reload };
}

// ---------------------------------------------------------------- formatting

export const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
  return fmtInt(n);
}
export function money(cents: number, currency = 'usd', compactIt = false): string {
  if (compactIt && Math.abs(cents) >= 1_000_000) return `$${compact(cents / 100)}`;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);
}
export const dateTime = (t: number | null | undefined) => (t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const dateOnly = (t: number | null | undefined) => (t ? new Date(t).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
export function ago(t: number | null | undefined): string {
  if (!t) return '—';
  const d = Date.now() - t;
  if (d < 60_000) return 'just now';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  if (d < 30 * 86_400_000) return `${Math.floor(d / 86_400_000)}d ago`;
  return dateOnly(t);
}

// ---------------------------------------------------------------- components

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="a-page-head">
      <div className="grow">
        <h1>{title}</h1>
        {sub && <p className="a-sub">{sub}</p>}
      </div>
      <div className="a-head-actions">{children}</div>
    </div>
  );
}

export function Card({ title, sub, actions, children, className = '' }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`a-card ${className}`}>
      {(title || actions) && (
        <header className="a-card-head">
          <div className="grow">
            {title && <h2>{title}</h2>}
            {sub && <p className="a-sub">{sub}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function StatTile({ label, value, sub, onClick }: { label: string; value: string; sub?: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`a-stat ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <span className="a-stat-label">{label}</span>
      <span className="a-stat-value">{value}</span>
      {sub && <span className="a-stat-sub">{sub}</span>}
    </Tag>
  );
}

export type Pill = 'good' | 'warn' | 'bad' | 'info' | 'muted' | 'accent';
export function Tag({ kind = 'muted', children }: { kind?: Pill; children: ReactNode }) {
  return <span className={`a-tag a-tag-${kind}`}>{children}</span>;
}

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  width?: string;
  sortKey?: string;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  loading,
  empty = 'Nothing here yet',
  sort,
  onSort,
}: {
  columns: Column<T>[];
  rows: T[] | null;
  rowKey: (r: T) => string;
  onRowClick?: (r: T) => void;
  loading?: boolean;
  empty?: string;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSort?: (key: string) => void;
}) {
  return (
    <div className={`a-table-wrap ${loading && rows ? 'refetching' : ''}`}>
      <table className="a-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ width: c.width, textAlign: c.align ?? 'left' }}>
                {c.sortKey && onSort ? (
                  <button className="a-sort" onClick={() => onSort(c.sortKey!)}>
                    {c.header}
                    {sort?.key === c.sortKey ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
                  </button>
                ) : (
                  c.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows === null ? (
            <tr>
              <td colSpan={columns.length} className="a-table-empty">
                <span className="spinner" />
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="a-table-empty">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr
                key={rowKey(r)}
                className={onRowClick ? 'clickable' : ''}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          onRowClick(r);
                        }
                      }
                    : undefined
                }
              >
                {columns.map((c) => (
                  <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return <div className="a-pager dim">{fmtInt(total)} total</div>;
  return (
    <div className="a-pager">
      <span className="dim">
        {fmtInt(page * pageSize + 1)}–{fmtInt(Math.min(total, (page + 1) * pageSize))} of {fmtInt(total)}
      </span>
      <button className="btn btn-sm icon-btn" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="Previous page">
        <ChevronLeft />
      </button>
      <span className="a-pager-num">
        {page + 1} / {pages}
      </span>
      <button className="btn btn-sm icon-btn" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} aria-label="Next page">
        <ChevronRight />
      </button>
    </div>
  );
}

export function Drawer({ title, sub, onClose, children, actions, wide }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="a-drawer-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className={`a-drawer ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <header className="a-drawer-head">
          <div className="grow">
            <h2>{title}</h2>
            {sub && <div className="a-sub">{sub}</div>}
          </div>
          <button className="btn btn-ghost icon-btn" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </header>
        {actions && <div className="a-drawer-actions">{actions}</div>}
        <div className="a-drawer-body">{children}</div>
      </aside>
    </div>
  );
}

/**
 * A labelled form field. Wraps a single input in a <label>; pass `group` when the content is several
 * controls (chips, segmented tabs, swatches) — a <label> would forward clicks on its caption to the
 * first button inside it.
 */
export function Field({ label, hint, children, group }: { label: string; hint?: ReactNode; children: ReactNode; group?: boolean }) {
  const id = useId();
  if (group) {
    return (
      <div className="a-field" role="group" aria-labelledby={id}>
        <span className="a-field-label" id={id}>
          {label}
        </span>
        {children}
        {hint && <span className="a-field-hint">{hint}</span>}
      </div>
    );
  }
  return (
    <label className="a-field">
      <span className="a-field-label">{label}</span>
      {children}
      {hint && <span className="a-field-hint">{hint}</span>}
    </label>
  );
}

export function Toggle({ on, onChange, label, disabled, ariaLabel }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; ariaLabel?: string }) {
  return (
    <label className={`a-toggle ${disabled ? 'disabled' : ''}`}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={ariaLabel ?? (label || undefined)}
        className="switch"
        data-on={on}
        disabled={disabled}
        onClick={() => onChange(!on)}
      />
      <span>{label}</span>
    </label>
  );
}

/** A destructive button that asks "are you sure?" inline. */
export function Confirm({
  label,
  confirmLabel = 'Confirm',
  onConfirm,
  kind = 'danger',
  icon,
  disabled,
  title,
}: {
  label: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  kind?: 'danger' | 'default';
  icon?: ReactNode;
  disabled?: boolean;
  /** Tooltip + accessible name, needed when the button is icon-only. */
  title?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button
      className="btn btn-sm btn-danger"
      onClick={(e) => {
        e.stopPropagation();
        setArmed(false);
        onConfirm();
      }}
    >
      {confirmLabel}?
    </button>
  ) : (
    <button
      className={`btn btn-sm ${kind === 'danger' ? 'a-btn-danger-ghost' : ''} ${label ? '' : 'icon-btn'}`}
      disabled={disabled}
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        setArmed(true);
      }}
    >
      {icon}
      {label}
    </button>
  );
}

export function SegmentedTabs<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="a-seg" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <span className="a-seg-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function ColorDot({ color }: { color: string }) {
  return <span className="a-color-dot" style={{ background: color }} />;
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}
