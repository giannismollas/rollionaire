import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { LogIn, Sparkles, UserPlus, Zap } from 'lucide-react';
import { BRAND } from '@shared/brand';
import type { RoomPreview } from '@shared/protocol';
import { api } from '../../lib/api';
import { useSession } from '../../store/session';
import { useUI } from '../../store/ui';
import { Logo } from '../components';
import { ScreenShell } from './shared';
import { sfx } from '../../lib/audio';

export function AuthScreen() {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const pendingJoin = useUI((s) => s.pendingJoin);
  const [preview, setPreview] = useState<RoomPreview | 'closed' | null>(null);

  // Invite link (/r/CODE): show whose table it is before they pick how to sign in.
  useEffect(() => {
    if (!pendingJoin) return;
    let alive = true;
    api<{ room: RoomPreview }>(`/rooms/${encodeURIComponent(pendingJoin)}`, { token: null })
      .then((r) => {
        if (!alive) return;
        setPreview(r.room);
        if (r.room.status !== 'lobby') useUI.getState().setPendingJoin(null); // a running game can't be joined
      })
      .catch(() => {
        if (!alive) return;
        setPreview('closed');
        useUI.getState().setPendingJoin(null); // nothing to join after signing in
      });
    return () => {
      alive = false;
    };
  }, [pendingJoin]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      sfx('turn');
    } catch (e) {
      sfx('error');
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const s = useSession.getState();
    void run(() => (tab === 'login' ? s.login(username.trim(), password) : s.register(username.trim(), password, email.trim() || undefined)));
  };

  return (
    <ScreenShell>
      <div className="auth-layout">
        <motion.div
          className="auth-col interactive"
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ type: 'spring', stiffness: 200, damping: 26 }}
        >
          <Logo size="lg" />
          <h1 className="hero-title">
            Roll the dice.
            <br />
            <span className="accent">Own the city.</span>
          </h1>
          <p className="hero-sub">{BRAND.shortPitch} Buy districts, build hotels, make deals — and bankrupt your friends in style.</p>

          {preview === 'closed' ? (
            <div className="invite-banner closed">
              <Sparkles /> That table has closed. You can still play — start your own table and invite friends with your player ID or a link.
            </div>
          ) : preview ? (
            <div className="invite-banner">
              <Sparkles />
              <span>
                <b>{preview.hostName}</b> invited you to <b>{preview.name}</b>
                <span className="invite-meta">
                  {' '}
                  · {preview.players}/{preview.maxPlayers} players{preview.status !== 'lobby' && ' · game already started'}
                </span>
                <br />
                {preview.status === 'lobby' ? 'Jump in as a guest — no sign-up needed — or use your account.' : 'Ask them for a new invite once this game ends.'}
              </span>
            </div>
          ) : (
            pendingJoin && (
              <div className="invite-banner">
                <Sparkles /> You were invited to table <b>{pendingJoin}</b> — jump in as a guest or sign in.
              </div>
            )
          )}

          <button className="btn btn-primary btn-xl btn-block" disabled={busy} onClick={() => void run(() => useSession.getState().guest())}>
            <Zap /> {pendingJoin && preview !== 'closed' ? 'Join as guest' : 'Play now as guest'}
          </button>
          <p className="guest-note dim">Guests get a player ID straight away, so friends can invite you.</p>

          <div className="or-divider">
            <span>or use an account</span>
          </div>

          <div className="panel panel-pad auth-card">
            <div className="tabs" role="tablist">
              <button className="tab grow" role="tab" aria-selected={tab === 'login'} onClick={() => setTab('login')}>
                <LogIn /> Sign in
              </button>
              <button className="tab grow" role="tab" aria-selected={tab === 'register'} onClick={() => setTab('register')}>
                <UserPlus /> Create account
              </button>
            </div>
            <form className="col auth-form" onSubmit={submit}>
              <div className="field">
                <label htmlFor="auth-user">{tab === 'login' ? 'Username or email' : 'Username'}</label>
                <input
                  id="auth-user"
                  className="input"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={tab === 'login' ? 'DiceQueen or you@example.com' : 'e.g. DiceQueen'}
                  maxLength={tab === 'login' ? 200 : 16}
                />
              </div>
              {tab === 'register' && (
                <div className="field">
                  <label htmlFor="auth-email">
                    Email <span className="dim">(optional)</span>
                  </label>
                  <input id="auth-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </div>
              )}
              <div className="field">
                <label htmlFor="auth-pass">Password</label>
                <input
                  id="auth-pass"
                  className="input"
                  type="password"
                  autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === 'register' ? 'At least 6 characters' : '••••••••'}
                />
              </div>
              {error && <div className="form-error">{error}</div>}
              <button className="btn btn-violet btn-lg btn-block" type="submit" disabled={busy || !username || !password}>
                {tab === 'login' ? 'Sign in' : 'Create account & play'}
              </button>
              {tab === 'login' && (
                <button type="button" className="link-btn forgot-link" onClick={() => useUI.getState().openModal({ kind: 'forgot' })}>
                  Forgot your password?
                </button>
              )}
            </form>
          </div>
          <p className="fine-print">Guest progress and your player ID are saved on this device. Create an account anytime from your profile to keep them forever.</p>
        </motion.div>
      </div>
    </ScreenShell>
  );
}
