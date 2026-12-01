import { useEffect, useState, type ComponentType, type FormEvent, type ReactNode } from 'react';
import {
  CreditCard,
  ExternalLink,
  Flag,
  Gavel,
  Gem,
  LayoutDashboard,
  Lock,
  Menu,
  Radio,
  ScrollText,
  Settings as SettingsIcon,
  ShieldAlert,
  ShoppingBag,
  Swords,
  Users,
  X,
} from 'lucide-react';
import type { AdminReport, Paged } from '@shared/admin';
import { BRAND } from '@shared/brand';
import { Logo, Toasts } from '../ui/components';
import { useCatalog } from '../lib/catalog';
import { Field, Tag, navigate, useAdmin, useData, useRoute } from './core';
import { Dashboard } from './pages/Dashboard';
import { Players } from './pages/Players';
import { Items } from './pages/Items';
import { Packs, Payments } from './pages/Commerce';
import { Reports } from './pages/Reports';
import { Moderation } from './pages/Moderation';
import { Live } from './pages/Live';
import { Audit, Matches } from './pages/Records';
import { Settings } from './pages/Settings';

interface NavItem {
  page: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  render: (id: string | null) => ReactNode;
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Overview',
    items: [
      { page: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, render: () => <Dashboard /> },
      { page: 'live', label: 'Live tables', icon: Radio, render: () => <Live /> },
    ],
  },
  {
    group: 'Community',
    items: [
      { page: 'players', label: 'Players', icon: Users, render: (id) => <Players id={id} /> },
      { page: 'reports', label: 'Reports', icon: Flag, render: (id) => <Reports id={id} /> },
      { page: 'moderation', label: 'Moderation', icon: Gavel, render: (id) => <Moderation id={id} /> },
      { page: 'matches', label: 'Matches', icon: Swords, render: (id) => <Matches id={id} /> },
    ],
  },
  {
    group: 'Store',
    items: [
      { page: 'items', label: 'Shop items', icon: ShoppingBag, render: (id) => <Items id={id} /> },
      { page: 'packs', label: 'Gem packs', icon: Gem, adminOnly: true, render: (id) => <Packs id={id} /> },
      { page: 'payments', label: 'Payments', icon: CreditCard, adminOnly: true, render: () => <Payments /> },
    ],
  },
  {
    group: 'System',
    items: [
      { page: 'settings', label: 'Settings', icon: SettingsIcon, adminOnly: true, render: () => <Settings /> },
      { page: 'audit', label: 'Audit log', icon: ScrollText, adminOnly: true, render: () => <Audit /> },
    ],
  },
];
const ALL = NAV.flatMap((g) => g.items);

export function AdminApp() {
  const status = useAdmin((s) => s.status);
  useEffect(() => {
    void useAdmin.getState().init();
  }, []);
  return (
    <>
      {status === 'loading' ? (
        <div className="a-boot">
          <span className="spinner" />
        </div>
      ) : status === 'locked' ? (
        <AccessGate />
      ) : (
        <Shell />
      )}
      <Toasts />
    </>
  );
}

/** Shown when the panel is locked (always in dev; in production only after a session expires). */
function AccessGate() {
  const unlock = useAdmin((s) => s.unlock);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    document.title = 'Locked';
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unlock(code);
    } catch (err) {
      setError((err as Error).message);
      setCode('');
      setBusy(false);
    }
  };
  return (
    <main className="a-login">
      <form className="a-login-card" onSubmit={(e) => void submit(e)} autoComplete="off">
        <h1>Locked</h1>
        <Field label="Access code">
          <input className="input" type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
        </Field>
        {error && (
          <p className="a-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary btn-lg" disabled={busy || !code}>
          {busy ? 'Checking…' : 'Unlock'}
        </button>
      </form>
    </main>
  );
}

function Shell() {
  const me = useAdmin((s) => s.me)!;
  const lock = useAdmin((s) => s.lock);
  const route = useRoute();
  const [menuOpen, setMenuOpen] = useState(false);
  const admin = me.role === 'admin';
  const current = ALL.find((i) => i.page === route.page);
  // Re-counted on every navigation so the badge drops as soon as a report is handled.
  const { data: openReports } = useData<Paged<AdminReport>>('/reports?status=open&pageSize=5', [route.page, route.id], 30_000);

  useEffect(() => {
    if (!current) navigate('dashboard', null, true);
  }, [current]);
  useEffect(() => {
    document.title = `${current?.label ?? 'Admin'} · ${BRAND.name} Admin`;
    setMenuOpen(false);
  }, [current, route.id]);
  useEffect(() => {
    void useCatalog.getState().load();
  }, []);

  const badge = (page: string) => (page === 'reports' && openReports?.total ? <span className="a-nav-badge">{openReports.total > 99 ? '99+' : openReports.total}</span> : null);

  return (
    <div className={`a-shell ${menuOpen ? 'menu-open' : ''}`}>
      <header className="a-topbar">
        <button className="btn btn-ghost icon-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu">
          <Menu />
        </button>
        <Logo size="sm" />
        <span className="grow" />
        {current && <b className="a-topbar-title">{current.label}</b>}
      </header>
      <div className="a-scrim" onClick={() => setMenuOpen(false)} />
      <nav className="a-side" aria-label="Admin">
        <div className="a-side-brand">
          <Logo size="sm" />
          <Tag kind="accent">Admin</Tag>
          <button className="btn btn-ghost icon-btn btn-sm a-side-close" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <X />
          </button>
        </div>
        <div className="a-nav">
          {NAV.map((g) => {
            const items = g.items.filter((i) => admin || !i.adminOnly);
            if (!items.length) return null;
            return (
              <div key={g.group} className="a-nav-group">
                <span className="a-nav-label">{g.group}</span>
                {items.map((i) => (
                  <a
                    key={i.page}
                    href={`/admin/${i.page}`}
                    className={`a-nav-item ${route.page === i.page ? 'active' : ''}`}
                    aria-current={route.page === i.page ? 'page' : undefined}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      navigate(i.page);
                    }}
                  >
                    <i.icon className="a-nav-icon" />
                    <span className="grow">{i.label}</span>
                    {badge(i.page)}
                  </a>
                ))}
              </div>
            );
          })}
        </div>
        <div className="a-side-foot">
          <a className="a-nav-item" href="/" target="_blank" rel="noreferrer">
            <ExternalLink className="a-nav-icon" />
            <span className="grow">Open the game</span>
          </a>
          <div className="a-me">
            <span className="a-me-avatar" aria-hidden="true">
              {me.username.slice(0, 1).toUpperCase()}
            </span>
            <span className="grow a-me-text">
              <b>{me.username}</b>
              <span className="dim">{me.role === 'admin' ? 'Admin' : 'Moderator'}</span>
            </span>
            <button className="btn btn-ghost icon-btn btn-sm" onClick={() => void lock()} title="Lock the panel" aria-label="Lock the panel">
              <Lock />
            </button>
          </div>
        </div>
      </nav>
      <main className="a-main" key={route.page}>
        {current && (current.adminOnly && !admin ? <NoAccess /> : current.render(route.id))}
      </main>
    </div>
  );
}

function NoAccess() {
  return (
    <div className="a-page">
      <div className="a-card a-noaccess">
        <ShieldAlert />
        <h2>Admins only</h2>
        <p className="dim">Your moderator account can’t open this page. Ask an admin if you need access.</p>
        <button className="btn" onClick={() => navigate('dashboard')}>
          Back to the dashboard
        </button>
      </div>
    </div>
  );
}
