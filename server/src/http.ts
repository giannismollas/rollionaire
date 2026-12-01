import express, { type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { PLAYER_COLORS } from '@shared/brand';
import { EQUIP_SLOTS, type EquipSlot } from '@shared/cosmetics';
import type { CatalogPayload } from '@shared/protocol';
import { db } from './db';
import { emitToUser } from './hub';
import { allItems, allPacks, catalogVersion, featured, prices } from './catalog';
import { getSettings } from './settings';
import { sendMail } from './mail';
import { createReport, ipBanned, normalizeIp } from './moderation';
import { cancelPending, completeSandbox, createCheckout, paymentFor, paymentProvider, paymentsOf } from './payments';
import { listPublicRooms, refreshSeat, roomOf, roomPreview } from './rooms';
import { leaderboard, listFriends, removeFriend, respondFriendRequest, sendFriendRequest } from './social';
import {
  EMAIL_RE,
  USERNAME_RE,
  banMessage,
  claimDaily,
  createSession,
  createUser,
  deleteSession,
  emailTaken,
  equipItem,
  getUser,
  getUserByLogin,
  getUserByName,
  hashPassword,
  isBanned,
  publicProfile,
  purchase,
  revokeSessions,
  setAvatarColor,
  setEmail,
  setPassword,
  sha256,
  toPublic,
  unequipSlot,
  uniqueGuestName,
  upgradeGuest,
  userFromToken,
  usernameTaken,
  verifyPassword,
  type UserRow,
} from './users';
import { BRAND } from '@shared/brand';

// ---------------------------------------------------------------- helpers

export function ipOf(req: Request): string | null {
  return normalizeIp(req.ip);
}

export function tokenOf(req: Request): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
}

/** Authenticated (and not banned) user, or responds 401/403. */
export function authed(req: Request, res: Response): UserRow | undefined {
  const user = userFromToken(tokenOf(req), ipOf(req));
  if (!user) {
    res.status(401).json({ error: 'Please sign in again' });
    return undefined;
  }
  if (isBanned(user)) {
    res.status(403).json({ error: banMessage(user), banned: true });
    return undefined;
  }
  return user;
}

const buckets = new Map<string, { count: number; reset: number }>();
export function limited(req: Request, res: Response, key: string, max: number, windowMs: number): boolean {
  const id = `${key}:${req.ip}`;
  const now = Date.now();
  const b = buckets.get(id);
  if (!b || now > b.reset) {
    buckets.set(id, { count: 1, reset: now + windowMs });
    return false;
  }
  b.count++;
  if (b.count > max) {
    res.status(429).json({ error: 'Too many attempts — try again in a minute' });
    return true;
  }
  return false;
}

export function bad(res: Response, error: string, status = 400): void {
  res.status(status).json({ error });
}

export function pushUser(userId: string): void {
  const u = getUser(userId);
  if (u) emitToUser(userId, 'user:update', toPublic(u));
}

export function publicOrigin(req: Request): string {
  return process.env.PUBLIC_URL?.replace(/\/$/, '') ?? `${req.protocol}://${req.get('host')}`;
}

function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

export async function sendVerification(userId: string, email: string, origin: string): Promise<void> {
  const { token, hash } = newToken();
  db.prepare('INSERT INTO email_verifications (token_hash, user_id, email, expires_at) VALUES (?, ?, ?, ?)').run(hash, userId, email, Date.now() + 3 * 86_400_000);
  const link = `${origin}/?verify=${token}`;
  await sendMail(email, `Confirm your ${BRAND.name} email`, `Hi!\n\nConfirm your email address for ${BRAND.name}:\n${link}\n\nThis link expires in 3 days. If you did not sign up, ignore this email.`);
}

export async function sendPasswordReset(user: UserRow, origin: string): Promise<void> {
  if (!user.email) return;
  const { token, hash } = newToken();
  db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hash, user.id, Date.now() + 3_600_000);
  const link = `${origin}/?reset=${token}`;
  await sendMail(
    user.email,
    `Reset your ${BRAND.name} password`,
    `Hi ${user.username},\n\nSomeone (hopefully you) asked to reset your password. Choose a new one here:\n${link}\n\nThis link expires in 1 hour. If you did not ask for this, you can ignore this email.`,
  );
}

const Credentials = z.object({
  username: z.string().trim(),
  password: z.string().min(1).max(200),
  email: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined)),
});

export function checkNewCredentials(username: string, password: string, email?: string): string | null {
  if (!USERNAME_RE.test(username)) return 'Usernames are 3–16 letters, numbers or underscores';
  if (password.length < 6) return 'Passwords need at least 6 characters';
  if (email && !EMAIL_RE.test(email)) return 'That email does not look right';
  return null;
}

// ---------------------------------------------------------------- routes

export function createApi(): express.Router {
  const r = express.Router();
  r.use(express.json({ limit: '64kb' }));

  r.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  r.get('/catalog', (_req, res) => {
    const s = getSettings();
    const provider = paymentProvider();
    const payload: CatalogPayload = {
      items: allItems(),
      packs: allPacks().filter((p) => p.active),
      featured: featured(),
      prices: prices(),
      payments: { enabled: provider !== 'none', provider },
      announcement: s.announcement.active && s.announcement.text ? s.announcement : null,
      maintenance: { active: s.features.maintenance, message: s.features.maintenanceMessage },
      version: catalogVersion(),
    };
    res.json(payload);
  });

  // --- auth
  r.post('/auth/guest', (req, res) => {
    if (limited(req, res, 'guest', 15, 60_000)) return;
    if (!getSettings().features.guestPlay) return bad(res, 'Guest play is disabled — please create an account', 403);
    if (ipBanned(ipOf(req))) return bad(res, 'Access from your network is blocked', 403);
    const user = createUser({ username: uniqueGuestName(), passHash: null, isGuest: true });
    res.json({ token: createSession(user.id), user: toPublic(user) });
  });

  r.post('/auth/register', async (req, res) => {
    if (limited(req, res, 'register', 10, 60_000)) return;
    if (!getSettings().features.registrationOpen) return bad(res, 'Registration is closed right now', 403);
    if (ipBanned(ipOf(req))) return bad(res, 'Access from your network is blocked', 403);
    const parsed = Credentials.safeParse(req.body);
    if (!parsed.success) return bad(res, 'Fill in a username and password');
    const { username, password, email } = parsed.data;
    const problem = checkNewCredentials(username, password, email);
    if (problem) return bad(res, problem);
    if (usernameTaken(username)) return bad(res, 'That username is taken');
    if (email && emailTaken(email)) return bad(res, 'That email is already used by another account');
    const user = createUser({ username, passHash: hashPassword(password), isGuest: false, email: email ?? null });
    if (email) void sendVerification(user.id, email, publicOrigin(req));
    res.json({ token: createSession(user.id), user: toPublic(user) });
  });

  r.post('/auth/login', (req, res) => {
    if (limited(req, res, 'login', 12, 60_000)) return;
    const parsed = Credentials.safeParse(req.body);
    if (!parsed.success) return bad(res, 'Fill in your username and password');
    const user = getUserByLogin(parsed.data.username);
    if (!user || !verifyPassword(parsed.data.password, user.pass_hash)) return bad(res, 'Wrong username or password', 401);
    if (isBanned(user)) return res.status(403).json({ error: banMessage(user), banned: true });
    if (ipBanned(ipOf(req)) && user.role === 'player') return bad(res, 'Access from your network is blocked', 403);
    res.json({ token: createSession(user.id), user: toPublic(user) });
  });

  r.post('/auth/upgrade', async (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    if (!user.is_guest) return bad(res, 'Your account is already registered');
    const parsed = Credentials.safeParse(req.body);
    if (!parsed.success) return bad(res, 'Fill in a username and password');
    const { username, password, email } = parsed.data;
    const problem = checkNewCredentials(username, password, email);
    if (problem) return bad(res, problem);
    if (usernameTaken(username, user.id)) return bad(res, 'That username is taken');
    if (email && emailTaken(email, user.id)) return bad(res, 'That email is already used by another account');
    upgradeGuest(user.id, username, hashPassword(password), email ?? null);
    if (email) void sendVerification(user.id, email, publicOrigin(req));
    pushUser(user.id);
    res.json({ user: toPublic(getUser(user.id)!) });
  });

  r.post('/auth/logout', (req, res) => {
    const token = tokenOf(req);
    if (token) deleteSession(token);
    res.json({ ok: true });
  });

  r.post('/auth/forgot', async (req, res) => {
    if (limited(req, res, 'forgot', 5, 15 * 60_000)) return;
    const login = String(req.body?.login ?? '').trim();
    const user = login ? getUserByLogin(login) : undefined;
    if (user && !user.is_guest && user.email && !isBanned(user)) await sendPasswordReset(user, publicOrigin(req));
    // Same answer either way so accounts can't be enumerated
    res.json({ ok: true, message: 'If that account has an email address, a reset link is on its way.' });
  });

  r.post('/auth/reset', (req, res) => {
    if (limited(req, res, 'reset', 10, 15 * 60_000)) return;
    const token = String(req.body?.token ?? '');
    const password = String(req.body?.password ?? '');
    if (password.length < 6) return bad(res, 'Passwords need at least 6 characters');
    const row = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(sha256(token)) as
      | { user_id: string; expires_at: number; used_at: number | null }
      | undefined;
    if (!row || row.used_at || row.expires_at < Date.now()) return bad(res, 'This reset link is invalid or has expired');
    const user = getUser(row.user_id);
    if (!user) return bad(res, 'Account not found');
    setPassword(user.id, hashPassword(password));
    db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(Date.now(), sha256(token));
    revokeSessions(user.id);
    res.json({ ok: true, username: user.username });
  });

  r.post('/auth/verify', (req, res) => {
    const token = String(req.body?.token ?? '');
    const row = db.prepare('SELECT * FROM email_verifications WHERE token_hash = ?').get(sha256(token)) as
      | { user_id: string; email: string; expires_at: number; used_at: number | null }
      | undefined;
    if (!row || row.used_at || row.expires_at < Date.now()) return bad(res, 'This verification link is invalid or has expired');
    const user = getUser(row.user_id);
    if (!user || (user.email ?? '').toLowerCase() !== row.email.toLowerCase()) return bad(res, 'This link is for an old email address');
    db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
    db.prepare('UPDATE email_verifications SET used_at = ? WHERE token_hash = ?').run(Date.now(), sha256(token));
    pushUser(user.id);
    res.json({ ok: true });
  });

  // --- me
  r.get('/me', (req, res) => {
    const user = authed(req, res);
    if (user) res.json({ user: toPublic(user) });
  });

  r.patch('/me', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    const color = req.body?.avatarColor;
    if (typeof color === 'string' && PLAYER_COLORS.some((c) => c.id === color)) setAvatarColor(user.id, color);
    pushUser(user.id);
    res.json({ user: toPublic(getUser(user.id)!) });
  });

  r.post('/me/daily', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    const result = claimDaily(user.id);
    if (!result.ok) return bad(res, result.error);
    pushUser(user.id);
    res.json({ user: toPublic(getUser(user.id)!), amount: result.amount });
  });

  r.post('/me/password', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    if (limited(req, res, 'pw', 10, 15 * 60_000)) return;
    if (user.is_guest) return bad(res, 'Create an account first');
    const current = String(req.body?.current ?? '');
    const next = String(req.body?.next ?? '');
    if (!verifyPassword(current, user.pass_hash)) return bad(res, 'Your current password is wrong', 401);
    if (next.length < 6) return bad(res, 'Passwords need at least 6 characters');
    setPassword(user.id, hashPassword(next));
    revokeSessions(user.id, tokenOf(req));
    res.json({ ok: true });
  });

  r.post('/me/email', async (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    if (limited(req, res, 'email', 6, 15 * 60_000)) return;
    if (user.is_guest) return bad(res, 'Create an account first');
    const email = String(req.body?.email ?? '').trim();
    if (!EMAIL_RE.test(email)) return bad(res, 'That email does not look right');
    if (emailTaken(email, user.id)) return bad(res, 'That email is already used by another account');
    if ((user.email ?? '').toLowerCase() !== email.toLowerCase()) setEmail(user.id, email);
    await sendVerification(user.id, email, publicOrigin(req));
    pushUser(user.id);
    res.json({ user: toPublic(getUser(user.id)!), message: 'Check your inbox for a confirmation link.' });
  });

  r.post('/me/logout-all', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    revokeSessions(user.id);
    res.json({ ok: true });
  });

  r.get('/me/payments', (req, res) => {
    const user = authed(req, res);
    if (user) res.json({ payments: paymentsOf(user.id) });
  });

  // --- shop
  r.post('/shop/buy', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    const result = purchase(user.id, String(req.body?.itemId ?? ''));
    if (!result.ok) return bad(res, result.error);
    pushUser(user.id);
    res.json({ user: toPublic(getUser(user.id)!) });
  });

  r.post('/shop/equip', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    const result = equipItem(user.id, String(req.body?.itemId ?? ''));
    if (!result.ok) return bad(res, result.error);
    refreshSeat(user.id);
    pushUser(user.id);
    res.json({ user: toPublic(getUser(user.id)!) });
  });

  r.post('/shop/unequip', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    const slot = String(req.body?.slot ?? '') as EquipSlot;
    if (!EQUIP_SLOTS.includes(slot)) return bad(res, 'Unknown slot');
    const result = unequipSlot(user.id, slot);
    if (!result.ok) return bad(res, result.error);
    refreshSeat(user.id);
    pushUser(user.id);
    res.json({ user: toPublic(getUser(user.id)!) });
  });

  // --- payments
  r.post('/payments/checkout', async (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    if (limited(req, res, 'checkout', 10, 60_000)) return;
    try {
      res.json(await createCheckout(user.id, String(req.body?.packId ?? ''), publicOrigin(req)));
    } catch (e) {
      bad(res, (e as Error).message);
    }
  });

  r.get('/payments/:id', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    const p = paymentFor(user.id, String(req.params.id));
    if (!p) return bad(res, 'Payment not found', 404);
    res.json({ payment: p, user: toPublic(getUser(user.id)!) });
  });

  r.post('/payments/:id/sandbox-complete', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    const result = completeSandbox(user.id, String(req.params.id));
    if (!result.ok) return bad(res, result.error);
    res.json({ user: toPublic(getUser(user.id)!) });
  });

  r.post('/payments/:id/cancel', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    cancelPending(user.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- reports
  r.post('/reports', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    const targetId = String(req.body?.targetId ?? '');
    const room = roomOf(user.id);
    const roomCode = room && room.seats.some((s) => s.id === targetId) ? room.code : null;
    const result = createReport(user.id, targetId, String(req.body?.reason ?? ''), String(req.body?.details ?? '').trim(), roomCode);
    if (!result.ok) return bad(res, result.error);
    res.json({ ok: true });
  });

  // --- social
  r.get('/friends', (req, res) => {
    const user = authed(req, res);
    if (user) res.json(listFriends(user.id));
  });

  r.post('/friends/request', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    if (limited(req, res, 'friend', 20, 60_000)) return;
    const result = sendFriendRequest(user.id, String(req.body?.query ?? req.body?.username ?? ''));
    if (!result.ok) return bad(res, result.error);
    res.json({ message: result.message, ...listFriends(user.id) });
  });

  r.post('/friends/respond', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    respondFriendRequest(user.id, String(req.body?.userId ?? ''), !!req.body?.accept);
    res.json(listFriends(user.id));
  });

  r.post('/friends/remove', (req, res) => {
    const user = authed(req, res);
    if (!user) return;
    removeFriend(user.id, String(req.body?.userId ?? ''));
    res.json(listFriends(user.id));
  });

  r.get('/leaderboard', (_req, res) => {
    res.json({ entries: leaderboard() });
  });

  r.get('/profile/:username', (req, res) => {
    const row = getUserByName(String(req.params.username));
    if (!row) return bad(res, 'Player not found', 404);
    res.json({ profile: publicProfile(row) });
  });

  r.get('/rooms', (_req, res) => {
    res.json({ rooms: listPublicRooms() });
  });

  // Invite-link preview, shown before signing in. The code itself is what grants entry.
  r.get('/rooms/:code', (req, res) => {
    if (limited(req, res, 'roomPreview', 60, 60_000)) return;
    const room = roomPreview(String(req.params.code));
    if (!room) return bad(res, 'This table is closed — ask for a new invite link', 404);
    res.json({ room });
  });

  return r;
}
