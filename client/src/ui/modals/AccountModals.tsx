import { useEffect, useState, type FormEvent } from 'react';
import { CreditCard, Flag, KeyRound, LogOut, Mail, MailCheck, ShieldCheck, ShieldAlert } from 'lucide-react';
import { formatPrice } from '@shared/cosmetics';
import type { PaymentPublic, ReportReason } from '@shared/protocol';
import { api } from '../../lib/api';
import { useCatalog } from '../../lib/catalog';
import { cancelPayment, completeSandbox } from '../../lib/payments';
import { useSession } from '../../store/session';
import { toast, useUI } from '../../store/ui';
import { Gems, Modal } from '../components';
import { GemPackArt } from '../cosmetics';
import { timeAgo } from '../../lib/format';

// ---------------------------------------------------------------- sandbox checkout

export function CheckoutModal({ paymentId, packId, onClose }: { paymentId: string; packId: string; onClose(): void }) {
  const pack = useCatalog((s) => s.packs.find((p) => p.id === packId));
  const [busy, setBusy] = useState(false);
  const close = () => {
    void cancelPayment(paymentId);
    onClose();
  };
  if (!pack) return null;
  return (
    <Modal onClose={close} title="Test checkout" icon={<CreditCard className="modal-ico" />}>
      <div className="modal-body col">
        <div className="sandbox-note">
          <ShieldAlert size={18} /> Development sandbox — no card is charged and no real money moves. In production this opens secure Stripe Checkout.
        </div>
        <div className="checkout-summary card">
          <GemPackArt pack={pack} size={84} />
          <div className="grow">
            <b>{pack.name}</b>
            <div>
              <Gems amount={pack.gems + pack.bonus} size={16} />
            </div>
          </div>
          <b className="num">{formatPrice(pack.priceCents, pack.currency)}</b>
        </div>
        <button
          className="btn btn-primary btn-lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const ok = await completeSandbox(paymentId);
            setBusy(false);
            if (ok) {
              toast('success', `+${(pack.gems + pack.bonus).toLocaleString('en-US')} gems added (test purchase)`);
              onClose();
            }
          }}
        >
          Complete test purchase
        </button>
        <button className="btn btn-ghost" onClick={close}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- report player

const REASONS: { value: ReportReason; label: string }[] = [
  { value: 'harassment', label: 'Harassment or hate' },
  { value: 'cheating', label: 'Cheating or exploiting' },
  { value: 'spam', label: 'Spam or advertising' },
  { value: 'name', label: 'Offensive name' },
  { value: 'other', label: 'Something else' },
];

export function ReportModal({ targetId, targetName, onClose }: { targetId: string; targetName: string; onClose(): void }) {
  const [reason, setReason] = useState<ReportReason>('harassment');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/reports', { body: { targetId, reason, details } });
      toast('success', `Thanks — our moderators will review ${targetName}`);
      onClose();
    } catch (err) {
      toast('error', (err as Error).message);
    }
    setBusy(false);
  };
  return (
    <Modal onClose={onClose} title={`Report ${targetName}`} icon={<Flag className="modal-ico" />}>
      <form className="modal-body col" onSubmit={submit}>
        <p className="muted">Reports are private. Recent chat from your table is attached so moderators can see what happened.</p>
        <div className="reason-list">
          {REASONS.map((r) => (
            <label key={r.value} className={`reason ${reason === r.value ? 'on' : ''}`}>
              <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} />
              {r.label}
            </label>
          ))}
        </div>
        <div className="field">
          <label htmlFor="report-details">Details (optional)</label>
          <textarea id="report-details" className="input textarea" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="What happened?" />
        </div>
        <button className="btn btn-danger btn-lg" disabled={busy}>
          <Flag /> Send report
        </button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- forgot / reset password

export function ForgotModal({ onClose }: { onClose(): void }) {
  const [login, setLogin] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={onClose} title="Forgot your password?" icon={<KeyRound className="modal-ico" />}>
      <form
        className="modal-body col"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = await api<{ message: string }>('/auth/forgot', { body: { login }, token: null });
            setSent(r.message);
          } catch (err) {
            toast('error', (err as Error).message);
          }
          setBusy(false);
        }}
      >
        {sent ? (
          <>
            <div className="sandbox-note ok">
              <MailCheck size={18} /> {sent}
            </div>
            <button type="button" className="btn btn-primary btn-lg" onClick={onClose}>
              Done
            </button>
          </>
        ) : (
          <>
            <p className="muted">Enter your username or email. If your account has an email address, we’ll send a reset link.</p>
            <input className="input" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Username or email" autoComplete="username" />
            <button className="btn btn-primary btn-lg" disabled={busy || !login.trim()}>
              Send reset link
            </button>
            <p className="fine-print">No email on your account? Ask a moderator to send you a reset link.</p>
          </>
        )}
      </form>
    </Modal>
  );
}

export function ResetModal({ token, onClose }: { token: string; onClose(): void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={onClose} title="Choose a new password" icon={<KeyRound className="modal-ico" />}>
      <form
        className="modal-body col"
        onSubmit={async (e) => {
          e.preventDefault();
          if (password !== confirm) return setError('The passwords do not match');
          setBusy(true);
          setError(null);
          try {
            const r = await api<{ username: string }>('/auth/reset', { body: { token, password }, token: null });
            toast('success', `Password updated — sign in as ${r.username}`);
            onClose();
          } catch (err) {
            setError((err as Error).message);
          }
          setBusy(false);
        }}
      >
        <div className="field">
          <label>New password</label>
          <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" />
        </div>
        <div className="field">
          <label>Repeat it</label>
          <input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {error && <div className="form-error">{error}</div>}
        <button className="btn btn-primary btn-lg" disabled={busy || password.length < 6}>
          Save password
        </button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- account & security

export function AccountModal({ onClose }: { onClose(): void }) {
  const user = useSession((s) => s.user);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [email, setEmail] = useState(user?.email ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [payments, setPayments] = useState<PaymentPublic[] | null>(null);

  useEffect(() => {
    api<{ payments: PaymentPublic[] }>('/me/payments')
      .then((r) => setPayments(r.payments))
      .catch(() => setPayments([]));
  }, []);

  if (!user) return null;
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast('error', (e as Error).message);
    }
    setBusy(null);
  };

  return (
    <Modal onClose={onClose} wide title="Account & security" icon={<ShieldCheck className="modal-ico" />}>
      <div className="modal-body account-grid">
        {user.isGuest ? (
          <div className="card account-card">
            <h3>You are playing as a guest</h3>
            <p className="muted">Create an account to keep your gems and items safe and sign in on other devices.</p>
            <button className="btn btn-primary" onClick={() => useUI.getState().openModal({ kind: 'upgrade' })}>
              Create account
            </button>
          </div>
        ) : (
          <>
            <form
              className="card account-card col"
              onSubmit={(e) => {
                e.preventDefault();
                void run('pw', async () => {
                  await useSession.getState().changePassword(current, next);
                  setCurrent('');
                  setNext('');
                  toast('success', 'Password changed — other devices were signed out');
                });
              }}
            >
              <h3>
                <KeyRound size={16} /> Change password
              </h3>
              <input className="input" type="password" autoComplete="current-password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} />
              <input className="input" type="password" autoComplete="new-password" placeholder="New password (6+ characters)" value={next} onChange={(e) => setNext(e.target.value)} />
              <button className="btn btn-violet" disabled={busy === 'pw' || !current || next.length < 6}>
                Update password
              </button>
            </form>
            <form
              className="card account-card col"
              onSubmit={(e) => {
                e.preventDefault();
                void run('email', async () => {
                  const msg = await useSession.getState().setEmail(email.trim());
                  toast('success', msg);
                });
              }}
            >
              <h3>
                <Mail size={16} /> Email
                {user.email && (user.emailVerified ? <span className="badge badge-lime">Verified</span> : <span className="badge badge-sun">Unverified</span>)}
              </h3>
              <p className="muted">Used for password resets. We never show it to other players.</p>
              <input className="input" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className="btn" disabled={busy === 'email' || !email.trim()}>
                {user.email && email.trim().toLowerCase() === user.email.toLowerCase() && !user.emailVerified ? 'Resend confirmation' : 'Save email'}
              </button>
            </form>
          </>
        )}
        <div className="card account-card col">
          <h3>
            <CreditCard size={16} /> Purchases
          </h3>
          {payments === null ? (
            <div className="spinner" />
          ) : payments.length === 0 ? (
            <p className="dim">No gem purchases yet.</p>
          ) : (
            <div className="mini-list">
              {payments.map((p) => (
                <div key={p.id} className="mini-row">
                  <Gems amount={p.gems} size={14} />
                  <span className="grow dim">{timeAgo(p.createdAt)}</span>
                  <span className={`badge ${p.status === 'paid' ? 'badge-lime' : p.status === 'refunded' ? 'badge-coral' : ''}`}>{p.status}</span>
                  <b className="num">{formatPrice(p.amountCents, p.currency)}</b>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card account-card col">
          <h3>
            <LogOut size={16} /> Sessions
          </h3>
          <p className="muted">Lost a device or used a shared computer? Sign out everywhere, including here.</p>
          <button className="btn btn-danger" onClick={() => void useSession.getState().logoutEverywhere()}>
            Sign out on all devices
          </button>
        </div>
      </div>
    </Modal>
  );
}
