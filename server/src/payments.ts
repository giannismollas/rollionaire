import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { db, transaction } from './db';
import { emitToUser } from './hub';
import { getPack } from './catalog';
import { addGems, getUser, toPublic } from './users';
import type { AdminPayment } from '@shared/admin';
import type { GemPack } from '@shared/cosmetics';
import type { PaymentPublic } from '@shared/protocol';

/**
 * Payments for gem packs.
 *  - stripe:  STRIPE_SECRET_KEY (+ STRIPE_WEBHOOK_SECRET) → hosted Stripe Checkout, fulfilled by webhook.
 *  - sandbox: development only (npm run dev, or PAYMENTS_SANDBOX=1) → a fake checkout that never charges.
 *  - none:    gem packs are shown as unavailable.
 */
export type Provider = 'stripe' | 'sandbox' | 'none';

const STRIPE_KEY = process.env.STRIPE_SECRET_KEY ?? '';
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? '';

export function paymentProvider(): Provider {
  if (STRIPE_KEY) return 'stripe';
  if (process.env.PAYMENTS_SANDBOX === '1' || process.argv.includes('--dev')) return 'sandbox';
  return 'none';
}

type Status = PaymentPublic['status'];

interface PaymentRow {
  id: string;
  user_id: string;
  pack_id: string;
  pack_name: string;
  gems: number;
  amount_cents: number;
  currency: string;
  status: Status;
  provider: string;
  provider_ref: string | null;
  payment_intent: string | null;
  created_at: number;
  updated_at: number;
  username?: string | null;
}

function toPublicPayment(r: PaymentRow): PaymentPublic {
  return { id: r.id, packId: r.pack_id, gems: r.gems, amountCents: r.amount_cents, currency: r.currency, status: r.status, provider: r.provider, createdAt: r.created_at };
}

export function toAdminPayment(r: PaymentRow): AdminPayment {
  return {
    id: r.id,
    userId: r.user_id,
    username: r.username ?? '(deleted)',
    packId: r.pack_id,
    packName: r.pack_name,
    gems: r.gems,
    amountCents: r.amount_cents,
    currency: r.currency,
    status: r.status,
    provider: r.provider,
    providerRef: r.provider_ref,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function getPayment(id: string): PaymentRow | undefined {
  return db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as PaymentRow | undefined;
}

export function paymentFor(userId: string, id: string): PaymentPublic | undefined {
  const r = getPayment(id);
  return r && r.user_id === userId ? toPublicPayment(r) : undefined;
}

export function paymentsOf(userId: string): PaymentPublic[] {
  return (db.prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(userId) as unknown as PaymentRow[]).map(toPublicPayment);
}

function setStatus(id: string, status: Status, extra: { ref?: string | null; intent?: string | null } = {}): void {
  db.prepare('UPDATE payments SET status = ?, provider_ref = COALESCE(?, provider_ref), payment_intent = COALESCE(?, payment_intent), updated_at = ? WHERE id = ?').run(
    status,
    extra.ref ?? null,
    extra.intent ?? null,
    Date.now(),
    id,
  );
}

function pushUser(userId: string): void {
  const u = getUser(userId);
  if (u) emitToUser(userId, 'user:update', toPublic(u));
}

// ---------------------------------------------------------------- checkout

async function stripeRequest(path: string, form: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = (json.error as { message?: string } | undefined)?.message ?? `Stripe error ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

export async function createCheckout(userId: string, packId: string, origin: string): Promise<{ paymentId: string; url: string | null; provider: Provider }> {
  const provider = paymentProvider();
  if (provider === 'none') throw new Error('Gem purchases are not available right now');
  const pack: GemPack | undefined = getPack(packId);
  if (!pack || !pack.active) throw new Error('That gem pack is not available');
  const user = getUser(userId);
  if (!user) throw new Error('Unknown user');
  const id = `pay_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const now = Date.now();
  const gems = pack.gems + pack.bonus;
  db.prepare(
    'INSERT INTO payments (id, user_id, pack_id, pack_name, gems, amount_cents, currency, status, provider, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(id, userId, pack.id, pack.name, gems, pack.priceCents, pack.currency, 'pending', provider, now, now);

  if (provider === 'sandbox') return { paymentId: id, url: null, provider };

  const session = await stripeRequest('checkout/sessions', {
    mode: 'payment',
    success_url: `${origin}/?payment=${id}`,
    cancel_url: `${origin}/?payment=${id}&canceled=1`,
    client_reference_id: id,
    'metadata[payment_id]': id,
    'metadata[user_id]': userId,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': pack.currency,
    'line_items[0][price_data][unit_amount]': String(pack.priceCents),
    'line_items[0][price_data][product_data][name]': `${gems.toLocaleString('en-US')} Gems — ${pack.name}`,
  });
  setStatus(id, 'pending', { ref: String(session.id) });
  return { paymentId: id, url: String(session.url), provider };
}

/** Credit the gems exactly once. */
export function fulfill(id: string, extra: { ref?: string | null; intent?: string | null } = {}): boolean {
  const done = transaction(() => {
    const p = getPayment(id);
    if (!p || p.status === 'paid' || p.status === 'refunded') return null;
    setStatus(id, 'paid', extra);
    addGems(p.user_id, p.gems, 'payment', id);
    db.prepare('UPDATE users SET spent_cents = spent_cents + ? WHERE id = ?').run(p.amount_cents, p.user_id);
    return p;
  });
  if (!done) return false;
  pushUser(done.user_id);
  emitToUser(done.user_id, 'toast', { kind: 'success', text: `+${done.gems.toLocaleString('en-US')} gems added — thank you!` });
  return true;
}

export function completeSandbox(userId: string, id: string): { ok: true } | { ok: false; error: string } {
  const p = getPayment(id);
  if (!p || p.user_id !== userId) return { ok: false, error: 'Payment not found' };
  if (p.provider !== 'sandbox' || paymentProvider() !== 'sandbox') return { ok: false, error: 'Not a sandbox payment' };
  if (p.status !== 'pending') return { ok: false, error: `Payment is ${p.status}` };
  fulfill(id, { ref: `sandbox_${Date.now()}` });
  return { ok: true };
}

export function cancelPending(userId: string, id: string): void {
  const p = getPayment(id);
  if (p && p.user_id === userId && p.status === 'pending') setStatus(id, 'canceled');
}

export async function refundPayment(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = getPayment(id);
  if (!p) return { ok: false, error: 'Payment not found' };
  if (p.status !== 'paid') return { ok: false, error: `Only paid payments can be refunded (this one is ${p.status})` };
  if (p.provider === 'stripe') {
    if (!STRIPE_KEY) return { ok: false, error: 'Stripe is not configured on this server' };
    if (!p.payment_intent) return { ok: false, error: 'Missing Stripe payment intent — refund it in the Stripe dashboard' };
    try {
      await stripeRequest('refunds', { payment_intent: p.payment_intent });
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
  transaction(() => {
    setStatus(id, 'refunded');
    addGems(p.user_id, -p.gems, 'refund', id);
    db.prepare('UPDATE users SET spent_cents = MAX(0, spent_cents - ?) WHERE id = ?').run(p.amount_cents, p.user_id);
  });
  pushUser(p.user_id);
  return { ok: true };
}

export function markPaidManually(id: string): boolean {
  return fulfill(id, { ref: 'manual' });
}

// ---------------------------------------------------------------- Stripe webhook

function verifyStripeSignature(payload: Buffer, header: string | undefined): boolean {
  if (!STRIPE_WEBHOOK_SECRET || !header) return false;
  const parts = Object.fromEntries(
    header.split(',').map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i), kv.slice(i + 1)];
    }),
  );
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = createHmac('sha256', STRIPE_WEBHOOK_SECRET).update(`${t}.${payload.toString('utf8')}`).digest();
  const sigs = header
    .split(',')
    .filter((kv) => kv.startsWith('v1='))
    .map((kv) => Buffer.from(kv.slice(3), 'hex'));
  return sigs.some((s) => s.length === expected.length && timingSafeEqual(s, expected));
}

export function handleStripeWebhook(payload: Buffer, signature: string | undefined): { status: number; body: string } {
  if (!verifyStripeSignature(payload, signature)) return { status: 400, body: 'invalid signature' };
  let event: { type: string; data: { object: Record<string, unknown> } };
  try {
    event = JSON.parse(payload.toString('utf8'));
  } catch {
    return { status: 400, body: 'invalid payload' };
  }
  const obj = event.data?.object ?? {};
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const id = String((obj.metadata as Record<string, string> | undefined)?.payment_id ?? obj.client_reference_id ?? '');
      if (id && obj.payment_status === 'paid') fulfill(id, { ref: String(obj.id), intent: obj.payment_intent ? String(obj.payment_intent) : null });
      break;
    }
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_failed': {
      const id = String((obj.metadata as Record<string, string> | undefined)?.payment_id ?? obj.client_reference_id ?? '');
      const p = id ? getPayment(id) : undefined;
      if (p && p.status === 'pending') setStatus(id, event.type.endsWith('failed') ? 'failed' : 'canceled');
      break;
    }
    case 'charge.refunded': {
      const intent = obj.payment_intent ? String(obj.payment_intent) : '';
      const p = intent ? (db.prepare('SELECT * FROM payments WHERE payment_intent = ?').get(intent) as PaymentRow | undefined) : undefined;
      if (p && p.status === 'paid') {
        transaction(() => {
          setStatus(p.id, 'refunded');
          addGems(p.user_id, -p.gems, 'refund', p.id);
          db.prepare('UPDATE users SET spent_cents = MAX(0, spent_cents - ?) WHERE id = ?').run(p.amount_cents, p.user_id);
        });
        pushUser(p.user_id);
      }
      break;
    }
  }
  return { status: 200, body: 'ok' };
}

// ---------------------------------------------------------------- admin queries

export function listPayments(opts: { status?: string; provider?: string; q?: string; from?: number; to?: number; page: number; pageSize: number }): {
  rows: AdminPayment[];
  total: number;
  totals: { paidCents: number; refundedCents: number; count: number };
} {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.status) {
    where.push('p.status = ?');
    args.push(opts.status);
  }
  if (opts.provider) {
    where.push('p.provider = ?');
    args.push(opts.provider);
  }
  if (opts.q) {
    where.push('(u.username LIKE ? OR p.id LIKE ? OR p.provider_ref LIKE ?)');
    args.push(`%${opts.q}%`, `%${opts.q}%`, `%${opts.q}%`);
  }
  if (opts.from) {
    where.push('p.created_at >= ?');
    args.push(opts.from);
  }
  if (opts.to) {
    where.push('p.created_at < ?');
    args.push(opts.to);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = 'FROM payments p LEFT JOIN users u ON u.id = p.user_id';
  const total = (db.prepare(`SELECT COUNT(*) AS n ${from} ${w}`).get(...args) as { n: number }).n;
  const sums = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents END), 0) AS paid,
              COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount_cents END), 0) AS refunded ${from} ${w}`,
    )
    .get(...args) as { paid: number; refunded: number };
  const rows = (db.prepare(`SELECT p.*, u.username AS username ${from} ${w} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`).all(...args, opts.pageSize, opts.page * opts.pageSize) as unknown as PaymentRow[]).map(
    toAdminPayment,
  );
  return { rows, total, totals: { paidCents: sums.paid, refundedCents: sums.refunded, count: total } };
}

export function paymentsOfUserAdmin(userId: string): AdminPayment[] {
  return (db.prepare('SELECT p.*, u.username AS username FROM payments p LEFT JOIN users u ON u.id = p.user_id WHERE p.user_id = ? ORDER BY p.created_at DESC').all(userId) as unknown as PaymentRow[]).map(
    toAdminPayment,
  );
}

// expire abandoned checkouts after 2 hours
setInterval(() => {
  db.prepare("UPDATE payments SET status = 'canceled', updated_at = ? WHERE status = 'pending' AND created_at < ?").run(Date.now(), Date.now() - 2 * 3_600_000);
}, 10 * 60_000).unref();
