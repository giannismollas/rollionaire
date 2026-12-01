import express, { type NextFunction, type Request, type Response } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import { statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PLAYER_COLORS } from '@shared/brand';
import { levelFromXp, utcDay, type ItemCategory } from '@shared/cosmetics';
import { normalizePublicId } from '@shared/ids';
import type {
  AdminMatch,
  AdminOverview,
  AdminPlayerDetail,
  AdminPlayerRow,
  AuditEntry,
  DaySeries,
  OutboxMail,
  ServerSettings,
} from '@shared/admin';
import { DATA_DIR, UPLOAD_DIR, db } from './db';
import { emitToUser, getIO, isOnline, onlineCount, presenceOf } from './hub';
import { CATEGORIES, RARITIES, allItems, allPacks, createItem, createPack, deleteItem, deletePack, getItem, updateItem, updatePack } from './catalog';
import { getSettings, updateSettings } from './settings';
import { mailConfigured } from './mail';
import { recentUserChat, searchChat } from './chatlog';
import {
  activeBanCount,
  auditLog,
  banIp,
  banUser,
  bansOf,
  disconnectUser,
  getReport,
  handleReport,
  listBans,
  listIpBans,
  listReports,
  muteUser,
  normalizeIp,
  openReportCount,
  reportsAbout,
  reportsBy,
  unbanIp,
  unbanUser,
  unmuteUser,
} from './moderation';
import { listPayments, markPaidManually, paymentProvider, paymentsOfUserAdmin, refundPayment } from './payments';
import { adminCloseRoom, adminKick, adminRoomMessage, adminRooms, leaveRoom, liveGameCount, roomCount, roomOf } from './rooms';
import { bad, checkNewCredentials, ipOf, publicOrigin, pushUser, sendVerification } from './http';
import { checkCode, closeOtherSessions, codeProblem, isOwner, openSession, panelToken, requirePanel, sessionCount as panelSessionCount, setAccessCode, setPanelCookie } from './panel';
import {
  EMAIL_RE,
  USERNAME_RE,
  addGems,
  createUser,
  deleteUser,
  emailTaken,
  equippedOf,
  getUser,
  grantItem,
  hashPassword,
  inventoryOf,
  isBanned,
  revokeItem,
  revokeSessions,
  sessionCount,
  setPassword,
  sha256,
  usernameTaken,
  type UserRow,
} from './users';

type Level = 'view' | 'moderate' | 'manage';

/**
 * Every admin route sits behind the panel's access code (panel.ts): a live panel session cookie
 * plus the X-Panel header. Game logins never reach these routes, whatever role the account has.
 * The level only documents how sensitive a route is.
 */
function staff(_level: Level) {
  return requirePanel;
}

const me = (res: Response) => res.locals.admin as UserRow;
const audit = (req: Request, res: Response, action: string, targetType: string | null, targetId: string | null, details?: unknown) =>
  auditLog(me(res).id, action, targetType, targetId, details ?? null, ipOf(req));

const page = (req: Request) => Math.max(0, Number(req.query.page ?? 0) | 0);
const pageSize = (req: Request, def = 25) => Math.min(200, Math.max(5, Number(req.query.pageSize ?? def) | 0));
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function catalogChanged(): void {
  getIO().emit('catalog:changed');
}

// ---------------------------------------------------------------- players

function toRow(u: UserRow): AdminPlayerRow {
  return {
    id: u.id,
    publicId: u.public_id ?? '',
    username: u.username,
    email: u.email,
    role: u.role,
    isGuest: !!u.is_guest,
    level: levelFromXp(u.xp),
    xp: u.xp,
    gems: u.gems,
    games: u.games_played,
    wins: u.games_won,
    createdAt: u.created_at,
    lastSeen: u.last_seen,
    online: isOnline(u.id),
    banned: isBanned(u),
    banUntil: u.ban_until > 0 ? u.ban_until : null,
    mutedUntil: u.muted_until,
    spentCents: u.spent_cents,
    lastIp: u.last_ip,
  };
}

function playerDetail(u: UserRow): AdminPlayerDetail {
  const ledger = db.prepare('SELECT id, delta, reason, ref, created_at AS createdAt FROM gem_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(u.id) as unknown as AdminPlayerDetail['ledger'];
  const matches = db
    .prepare(
      `SELECT m.id, m.ended_at AS endedAt, mp.place, mp.net_worth AS netWorth, mp.gems,
              (SELECT COUNT(*) FROM match_players x WHERE x.match_id = m.id) AS players, m.winner_name AS winnerName
       FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = ? ORDER BY m.ended_at DESC LIMIT 30`,
    )
    .all(u.id) as unknown as AdminPlayerDetail['matches'];
  return {
    ...toRow(u),
    emailVerified: !!u.email_verified,
    notes: u.notes ?? '',
    equipped: equippedOf(u),
    inventory: inventoryOf(u.id),
    ledger,
    payments: paymentsOfUserAdmin(u.id),
    matches,
    bans: bansOf(u.id),
    reportsAgainst: reportsAbout(u.id),
    reportsBy: reportsBy(u.id),
    chat: recentUserChat(u.id, 60),
    sessions: sessionCount(u.id),
    presence: presenceOf(u.id),
  };
}

// ---------------------------------------------------------------- stats

const DAY = 86_400_000;

function overview(includeMoney: boolean, days = 30): AdminOverview {
  const now = Date.now();
  const span = Math.min(90, Math.max(7, days));
  const startToday = Date.parse(`${utcDay()}T00:00:00.000Z`);
  const one = (sql: string, ...args: (string | number)[]) => Number((db.prepare(sql).get(...args) as { n: number | null }).n ?? 0);

  const revenueAll = one("SELECT SUM(amount_cents) AS n FROM payments WHERE status = 'paid'");
  const payingUsers = one("SELECT COUNT(DISTINCT user_id) AS n FROM payments WHERE status = 'paid'");
  const kpis: AdminOverview['kpis'] = {
    players: one('SELECT COUNT(*) AS n FROM users'),
    registered: one('SELECT COUNT(*) AS n FROM users WHERE is_guest = 0'),
    guests: one('SELECT COUNT(*) AS n FROM users WHERE is_guest = 1'),
    newToday: one('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', startToday),
    new7d: one('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', now - 7 * DAY),
    dau: one('SELECT COUNT(*) AS n FROM activity_daily WHERE day = ?', utcDay()),
    mau: one('SELECT COUNT(DISTINCT user_id) AS n FROM activity_daily WHERE day >= ?', utcDay(new Date(now - 29 * DAY))),
    onlineNow: onlineCount(),
    liveRooms: roomCount(),
    liveGames: liveGameCount(),
    gamesToday: one('SELECT COUNT(*) AS n FROM matches WHERE ended_at >= ?', startToday),
    games7d: one('SELECT COUNT(*) AS n FROM matches WHERE ended_at >= ?', now - 7 * DAY),
    revenueTodayCents: includeMoney ? one("SELECT SUM(amount_cents) AS n FROM payments WHERE status = 'paid' AND updated_at >= ?", startToday) : 0,
    revenue30dCents: includeMoney ? one("SELECT SUM(amount_cents) AS n FROM payments WHERE status = 'paid' AND updated_at >= ?", now - 30 * DAY) : 0,
    revenueAllCents: includeMoney ? revenueAll : 0,
    payingUsers: includeMoney ? payingUsers : 0,
    arppuCents: includeMoney && payingUsers ? Math.round(revenueAll / payingUsers) : 0,
    openReports: openReportCount(),
    activeBans: activeBanCount(),
    gemsInCirculation: one('SELECT SUM(gems) AS n FROM users'),
    gemsSpent30d: -one("SELECT SUM(delta) AS n FROM gem_ledger WHERE reason = 'purchase' AND created_at >= ?", now - 30 * DAY),
    gemsEarned30d: one("SELECT SUM(delta) AS n FROM gem_ledger WHERE delta > 0 AND reason IN ('match', 'daily', 'signup') AND created_at >= ?", now - 30 * DAY),
  };

  const since = Date.parse(`${utcDay(new Date(now - (span - 1) * DAY))}T00:00:00.000Z`);
  const byDay = (sql: string): Map<string, number> => {
    const rows = db.prepare(sql).all(since) as { d: string; n: number }[];
    return new Map(rows.map((r) => [r.d, Number(r.n)]));
  };
  const D = "strftime('%Y-%m-%d', {col} / 1000, 'unixepoch')";
  const signups = byDay(`SELECT ${D.replace('{col}', 'created_at')} AS d, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY d`);
  const games = byDay(`SELECT ${D.replace('{col}', 'ended_at')} AS d, COUNT(*) AS n FROM matches WHERE ended_at >= ? GROUP BY d`);
  const revenue = includeMoney
    ? byDay(`SELECT ${D.replace('{col}', 'updated_at')} AS d, SUM(amount_cents) AS n FROM payments WHERE status = 'paid' AND updated_at >= ? GROUP BY d`)
    : new Map<string, number>();
  const spent = byDay(`SELECT ${D.replace('{col}', 'created_at')} AS d, -SUM(delta) AS n FROM gem_ledger WHERE reason = 'purchase' AND created_at >= ? GROUP BY d`);
  const dauRows = db.prepare('SELECT day AS d, COUNT(*) AS n FROM activity_daily WHERE day >= ? GROUP BY day').all(utcDay(new Date(since))) as { d: string; n: number }[];
  const dau = new Map(dauRows.map((r) => [r.d, Number(r.n)]));
  const series: DaySeries[] = [];
  for (let i = span - 1; i >= 0; i--) {
    const day = utcDay(new Date(now - i * DAY));
    series.push({ day, signups: signups.get(day) ?? 0, dau: dau.get(day) ?? 0, games: games.get(day) ?? 0, revenueCents: revenue.get(day) ?? 0, gemsSpent: spent.get(day) ?? 0 });
  }

  const top = db.prepare('SELECT item_id, COUNT(*) AS sales, SUM(price) AS gems FROM purchases GROUP BY item_id ORDER BY sales DESC, gems DESC LIMIT 8').all() as {
    item_id: string;
    sales: number;
    gems: number;
  }[];
  const recentUsers = db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 8').all() as unknown as UserRow[];
  return {
    kpis,
    series,
    topItems: top.map((t) => {
      const item = getItem(t.item_id);
      return { itemId: t.item_id, name: item?.name ?? t.item_id, category: item?.category ?? '?', sales: Number(t.sales), gems: Number(t.gems) };
    }),
    recentPayments: includeMoney ? listPayments({ page: 0, pageSize: 8 }).rows : [],
    recentSignups: recentUsers.map(toRow),
    recentReports: listReports('open', 0, 5).rows,
    currency: allPacks()[0]?.currency ?? 'usd',
  };
}

// ---------------------------------------------------------------- validation

const HEX = /^#[0-9a-fA-F]{6}$/;
const hexList = z.array(z.string().regex(HEX)).min(1).max(8);

function validateData(category: ItemCategory, data: unknown): string | null {
  if (data === undefined || data === null) return ['dice', 'board', 'trail', 'celebration', 'title', 'frame'].includes(category) ? 'Missing item settings' : null;
  if (typeof data !== 'object' || JSON.stringify(data).length > 8000) return 'Item settings are invalid';
  const d = data as Record<string, unknown>;
  switch (category) {
    case 'dice': {
      const ok = z
        .object({ body: z.object({ color: z.string().regex(HEX) }).passthrough(), pips: z.object({ color: z.string().regex(HEX) }).passthrough() })
        .safeParse(d).success;
      return ok ? null : 'Dice need a body color and a pip color';
    }
    case 'trail':
    case 'celebration': {
      const ok = z
        .object({ shape: z.enum(['spark', 'heart', 'coin', 'bubble', 'star', 'leaf', 'confetti', 'bill']), colors: hexList })
        .passthrough()
        .safeParse(d).success;
      return ok ? null : 'Pick a particle shape and 1–8 colors';
    }
    case 'title': {
      const ok = z
        .object({ text: z.string().trim().min(1).max(24), color: z.string().regex(HEX) })
        .passthrough()
        .safeParse(d).success;
      return ok ? null : 'Titles need text (max 24 chars) and a color';
    }
    case 'frame':
      return z.object({ colors: hexList }).passthrough().safeParse(d).success ? null : 'Frames need 1–8 colors';
    case 'board':
      return typeof d.skyTop === 'string' && typeof d.board === 'object' ? null : 'Board themes need sky and board colors';
    default:
      return null;
  }
}

const ItemSchema = z.object({
  id: z.string().optional(),
  category: z.enum(CATEGORIES as [ItemCategory, ...ItemCategory[]]),
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(200).optional(),
  price: z.number().int().min(0).max(1_000_000),
  rarity: z.enum(RARITIES as ['common', 'rare', 'epic', 'legendary']),
  free: z.boolean().optional(),
  glyph: z.string().max(16).nullable().optional(),
  active: z.boolean().optional(),
  sort: z.number().int().min(0).max(100_000).optional(),
  data: z.unknown().optional(),
  modelUrl: z.string().max(300).nullable().optional(),
  imageUrl: z.string().max(300).nullable().optional(),
});

function urlOk(url: string | null | undefined, kind: 'models' | 'images'): boolean {
  if (!url) return true;
  return url.startsWith(`/uploads/${kind}/`) || url.startsWith('/assets/');
}

const PackSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(40),
  gems: z.number().int().min(1).max(10_000_000),
  bonus: z.number().int().min(0).max(10_000_000).optional(),
  priceCents: z.number().int().min(50).max(100_000_00),
  currency: z.string().trim().length(3).optional(),
  active: z.boolean().optional(),
  sort: z.number().int().min(0).max(10_000).optional(),
  badge: z.string().trim().max(20).nullable().optional(),
});

// ---------------------------------------------------------------- router

export function createAdminApi(): express.Router {
  const r = express.Router();
  r.use(express.json({ limit: '256kb' }));

  r.get('/me', staff('view'), (_req, res) => {
    const u = me(res);
    res.json({ id: u.id, username: u.username, role: u.role });
  });

  r.get('/overview', staff('view'), (req, res) => {
    res.json(overview(me(res).role === 'admin', Number(req.query.days) || 30));
  });

  r.get('/system', staff('manage'), (_req, res) => {
    // WAL mode: recent writes live in the -wal file until SQLite checkpoints them into the main file.
    let dbBytes = 0;
    for (const suffix of ['', '-wal']) {
      try {
        dbBytes += statSync(path.join(DATA_DIR, `rollionaire.db${suffix}`)).size;
      } catch {
        /* missing file */
      }
    }
    res.json({
      node: process.version,
      uptimeSec: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      dbBytes,
      paymentProvider: paymentProvider(),
      stripeWebhook: !!process.env.STRIPE_WEBHOOK_SECRET,
      smtp: mailConfigured(),
      publicUrl: process.env.PUBLIC_URL ?? null,
    });
  });

  // --- players
  r.get('/players', staff('view'), (req, res) => {
    const q = str(req.query.q);
    const status = str(req.query.status);
    const sortKey = str(req.query.sort) || 'created';
    const dir = str(req.query.dir) === 'asc' ? 'ASC' : 'DESC';
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q) {
      where.push('(username LIKE ? OR email LIKE ? OR id = ? OR last_ip = ? OR public_id = ?)');
      args.push(`%${q}%`, `%${q}%`, q, q, normalizePublicId(q) ?? '');
    }
    const now = Date.now();
    switch (status) {
      case 'banned':
        where.push('ban_until > ?');
        args.push(now);
        break;
      case 'muted':
        where.push('muted_until > ?');
        args.push(now);
        break;
      case 'guest':
        where.push('is_guest = 1');
        break;
      case 'registered':
        where.push('is_guest = 0');
        break;
      case 'staff':
        where.push("role IN ('admin', 'moderator')");
        break;
      case 'paying':
        where.push('spent_cents > 0');
        break;
    }
    const role = str(req.query.role);
    if (role) {
      where.push('role = ?');
      args.push(role);
    }
    const sortCol =
      { created: 'created_at', lastSeen: 'last_seen', gems: 'gems', games: 'games_played', wins: 'games_won', username: 'username', spent: 'spent_cents', level: 'xp' }[sortKey] ??
      'created_at';
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    let rows = db.prepare(`SELECT * FROM users ${w} ORDER BY ${sortCol} ${dir}`).all(...args) as unknown as UserRow[];
    if (status === 'online') rows = rows.filter((u) => isOnline(u.id));
    const p = page(req);
    const ps = pageSize(req);
    res.json({ rows: rows.slice(p * ps, p * ps + ps).map(toRow), total: rows.length, page: p, pageSize: ps });
  });

  r.get('/players/:id', staff('view'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    res.json(playerDetail(u));
  });

  r.post('/players', staff('manage'), (req, res) => {
    const username = str(req.body?.username);
    const password = String(req.body?.password ?? '');
    const email = str(req.body?.email) || undefined;
    const role = ['player', 'moderator', 'admin'].includes(req.body?.role) ? req.body.role : 'player';
    const problem = checkNewCredentials(username, password, email);
    if (problem) return bad(res, problem);
    if (usernameTaken(username)) return bad(res, 'That username is taken');
    if (email && emailTaken(email)) return bad(res, 'That email is already used');
    const gems = Number.isFinite(req.body?.gems) ? Math.max(0, Math.floor(req.body.gems)) : undefined;
    const user = createUser({ username, passHash: hashPassword(password), isGuest: false, email: email ?? null, role, gems });
    if (req.body?.emailVerified && email) db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
    audit(req, res, 'player.create', 'user', user.id, { username, role, email: email ?? null });
    res.json(playerDetail(getUser(user.id)!));
  });

  // The owner account behind the access code can't be edited, banned or deleted from the panel.
  r.use('/players/:id', (req, res, next) => {
    if (req.method !== 'GET' && isOwner(String(req.params.id))) return bad(res, 'The panel owner account is managed with the access code, not here', 403);
    next();
  });

  r.patch('/players/:id', staff('moderate'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    const admin = me(res);
    const b = req.body ?? {};
    const changes: Record<string, unknown> = {};
    if (typeof b.notes === 'string') {
      db.prepare('UPDATE users SET notes = ? WHERE id = ?').run(b.notes.slice(0, 4000), u.id);
      changes.notes = true;
    }
    const managing = admin.role === 'admin';
    if (typeof b.username === 'string' && b.username !== u.username) {
      if (!USERNAME_RE.test(b.username)) return bad(res, 'Usernames are 3–16 letters, numbers or underscores');
      if (usernameTaken(b.username, u.id)) return bad(res, 'That username is taken');
      db.prepare('UPDATE users SET username = ? WHERE id = ?').run(b.username, u.id);
      changes.username = [u.username, b.username];
    }
    if (managing && b.email !== undefined && b.email !== u.email) {
      const email = b.email ? String(b.email).trim() : null;
      if (email && !EMAIL_RE.test(email)) return bad(res, 'That email does not look right');
      if (email && emailTaken(email, u.id)) return bad(res, 'That email is already used');
      db.prepare('UPDATE users SET email = ?, email_verified = 0 WHERE id = ?').run(email, u.id);
      changes.email = [u.email, email];
    }
    if (managing && typeof b.emailVerified === 'boolean') {
      db.prepare('UPDATE users SET email_verified = ? WHERE id = ?').run(b.emailVerified ? 1 : 0, u.id);
      changes.emailVerified = b.emailVerified;
    }
    if (managing && typeof b.role === 'string' && b.role !== u.role) {
      if (!['player', 'moderator', 'admin'].includes(b.role)) return bad(res, 'Unknown role');
      if (u.id === admin.id) return bad(res, 'You cannot change your own role');
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(b.role, u.id);
      changes.role = [u.role, b.role];
    }
    if (managing && typeof b.avatarColor === 'string' && PLAYER_COLORS.some((c) => c.id === b.avatarColor)) {
      db.prepare('UPDATE users SET avatar_color = ? WHERE id = ?').run(b.avatarColor, u.id);
      changes.avatarColor = b.avatarColor;
    }
    if (managing && Number.isFinite(b.xp)) {
      db.prepare('UPDATE users SET xp = ? WHERE id = ?').run(Math.max(0, Math.floor(b.xp)), u.id);
      changes.xp = [u.xp, b.xp];
    }
    if (Object.keys(changes).length) audit(req, res, 'player.update', 'user', u.id, changes);
    pushUser(u.id);
    res.json(playerDetail(getUser(u.id)!));
  });

  r.post('/players/:id/password', staff('manage'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    const password = String(req.body?.password ?? '');
    if (password.length < 6) return bad(res, 'Passwords need at least 6 characters');
    setPassword(u.id, hashPassword(password));
    if (u.is_guest) db.prepare('UPDATE users SET is_guest = 0 WHERE id = ?').run(u.id);
    revokeSessions(u.id);
    audit(req, res, 'player.password', 'user', u.id);
    res.json({ ok: true });
  });

  r.post('/players/:id/reset-link', staff('manage'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), u.id, Date.now() + 24 * 3_600_000);
    audit(req, res, 'player.resetLink', 'user', u.id);
    res.json({ link: `${publicOrigin(req)}/?reset=${token}`, expiresInHours: 24 });
  });

  r.post('/players/:id/verify-email', staff('manage'), async (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u || !u.email) return bad(res, 'This player has no email address');
    await sendVerification(u.id, u.email, publicOrigin(req));
    audit(req, res, 'player.sendVerification', 'user', u.id);
    res.json({ ok: true });
  });

  r.post('/players/:id/gems', staff('manage'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    const delta = Math.trunc(Number(req.body?.delta));
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 10_000_000) return bad(res, 'Enter a gem amount');
    const reason = str(req.body?.reason).slice(0, 120) || 'admin adjustment';
    addGems(u.id, delta, 'admin', `${me(res).username}: ${reason}`);
    audit(req, res, 'player.gems', 'user', u.id, { delta, reason });
    pushUser(u.id);
    if (delta > 0) emitToUser(u.id, 'toast', { kind: 'success', text: `You received ${delta.toLocaleString('en-US')} gems!` });
    res.json(playerDetail(getUser(u.id)!));
  });

  r.post('/players/:id/items', staff('manage'), (req, res) => {
    const u = getUser(String(req.params.id));
    const itemId = str(req.body?.itemId);
    if (!u) return bad(res, 'Player not found', 404);
    if (!getItem(itemId)) return bad(res, 'Unknown item');
    grantItem(u.id, itemId);
    audit(req, res, 'player.grantItem', 'user', u.id, { itemId });
    pushUser(u.id);
    res.json(playerDetail(getUser(u.id)!));
  });

  r.delete('/players/:id/items/:itemId', staff('manage'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    revokeItem(u.id, String(req.params.itemId));
    audit(req, res, 'player.revokeItem', 'user', u.id, { itemId: req.params.itemId });
    pushUser(u.id);
    res.json(playerDetail(getUser(u.id)!));
  });

  const canModerate = (res: Response, target: UserRow): string | null => {
    const admin = me(res);
    if (target.id === admin.id) return 'You cannot do that to your own account';
    if (target.role === 'admin' && admin.role !== 'admin') return 'Moderators cannot act on admins';
    return null;
  };

  r.post('/players/:id/ban', staff('moderate'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    const why = canModerate(res, u);
    if (why) return bad(res, why, 403);
    const reason = str(req.body?.reason).slice(0, 300) || 'Violation of the rules';
    const hours = req.body?.hours === null || req.body?.hours === undefined ? null : Number(req.body.hours);
    if (hours !== null && (!Number.isFinite(hours) || hours <= 0)) return bad(res, 'Pick a ban duration');
    banUser(u.id, reason, hours === null ? null : hours * 3_600_000, me(res).id);
    if (req.body?.ipBan && u.last_ip) banIp(u.last_ip, `Linked to ${u.username}: ${reason}`, hours === null ? null : hours * 3_600_000, me(res).id);
    audit(req, res, 'player.ban', 'user', u.id, { reason, hours, ipBan: !!req.body?.ipBan });
    res.json(playerDetail(getUser(u.id)!));
  });

  r.post('/players/:id/unban', staff('moderate'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    unbanUser(u.id, me(res).id);
    audit(req, res, 'player.unban', 'user', u.id);
    res.json(playerDetail(getUser(u.id)!));
  });

  r.post('/players/:id/mute', staff('moderate'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    const why = canModerate(res, u);
    if (why) return bad(res, why, 403);
    const minutes = Math.max(1, Math.min(60 * 24 * 30, Number(req.body?.minutes) || 60));
    const reason = str(req.body?.reason).slice(0, 200);
    muteUser(u.id, minutes, reason);
    audit(req, res, 'player.mute', 'user', u.id, { minutes, reason });
    pushUser(u.id);
    res.json(playerDetail(getUser(u.id)!));
  });

  r.post('/players/:id/unmute', staff('moderate'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    unmuteUser(u.id);
    audit(req, res, 'player.unmute', 'user', u.id);
    pushUser(u.id);
    res.json(playerDetail(getUser(u.id)!));
  });

  r.post('/players/:id/kick', staff('moderate'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    const why = canModerate(res, u);
    if (why) return bad(res, why, 403);
    const room = roomOf(u.id);
    if (room) {
      emitToUser(u.id, 'room:kicked', str(req.body?.reason) || 'You were removed from the table by a moderator');
      leaveRoom(u.id, `${u.username} was removed by a moderator.`);
    }
    disconnectUser(u.id);
    audit(req, res, 'player.kick', 'user', u.id, { room: room?.code ?? null });
    res.json({ ok: true });
  });

  r.post('/players/:id/sessions/revoke', staff('moderate'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    const n = revokeSessions(u.id);
    disconnectUser(u.id);
    audit(req, res, 'player.revokeSessions', 'user', u.id, { sessions: n });
    res.json({ ok: true, revoked: n });
  });

  r.delete('/players/:id', staff('manage'), (req, res) => {
    const u = getUser(String(req.params.id));
    if (!u) return bad(res, 'Player not found', 404);
    if (u.id === me(res).id) return bad(res, 'You cannot delete your own account here');
    if (roomOf(u.id)) leaveRoom(u.id);
    disconnectUser(u.id);
    deleteUser(u.id);
    audit(req, res, 'player.delete', 'user', u.id, { username: u.username, email: u.email });
    res.json({ ok: true });
  });

  // --- live rooms
  r.get('/rooms', staff('view'), (_req, res) => {
    res.json({ rooms: adminRooms() });
  });

  r.post('/rooms/:code/close', staff('moderate'), (req, res) => {
    const code = String(req.params.code);
    if (!adminCloseRoom(code, str(req.body?.reason))) return bad(res, 'Room not found', 404);
    audit(req, res, 'room.close', 'room', code, { reason: str(req.body?.reason) });
    res.json({ ok: true });
  });

  r.post('/rooms/:code/kick', staff('moderate'), (req, res) => {
    const code = String(req.params.code);
    const userId = str(req.body?.userId);
    const target = getUser(userId);
    if (target) {
      const why = canModerate(res, target);
      if (why) return bad(res, why, 403);
    }
    if (!adminKick(code, userId, str(req.body?.reason))) return bad(res, 'Player is not at that table');
    audit(req, res, 'room.kick', 'room', code, { userId });
    res.json({ ok: true });
  });

  r.post('/rooms/:code/message', staff('moderate'), (req, res) => {
    const code = String(req.params.code);
    const text = str(req.body?.text).slice(0, 300);
    if (!text) return bad(res, 'Write a message');
    if (!adminRoomMessage(code, text)) return bad(res, 'Room not found', 404);
    audit(req, res, 'room.message', 'room', code, { text });
    res.json({ ok: true });
  });

  r.post('/broadcast', staff('moderate'), (req, res) => {
    const text = str(req.body?.text).slice(0, 300);
    const level = ['info', 'warning', 'success'].includes(req.body?.level) ? req.body.level : 'info';
    if (!text) return bad(res, 'Write a message');
    getIO().emit('toast', { kind: level === 'warning' ? 'error' : level === 'success' ? 'success' : 'info', text: `📣 ${text}` });
    if (req.body?.pin) {
      updateSettings({ announcement: { text, level, active: true } }, me(res).id);
      getIO().emit('announcement', { text, level, active: true });
    }
    audit(req, res, 'broadcast', null, null, { text, level, pin: !!req.body?.pin });
    res.json({ ok: true });
  });

  // --- matches
  r.get('/matches', staff('view'), (req, res) => {
    const p = page(req);
    const ps = pageSize(req);
    const q = str(req.query.q);
    const w = q ? 'WHERE m.id IN (SELECT match_id FROM match_players WHERE name LIKE ?) OR m.room_code = ?' : '';
    const args = q ? [`%${q}%`, q.toUpperCase()] : [];
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM matches m ${w}`).get(...args) as { n: number }).n;
    const matches = db.prepare(`SELECT * FROM matches m ${w} ORDER BY m.ended_at DESC LIMIT ? OFFSET ?`).all(...args, ps, p * ps) as {
      id: string;
      room_code: string | null;
      started_at: number;
      ended_at: number;
      winner_name: string | null;
      rounds: number;
    }[];
    const playersStmt = db.prepare('SELECT * FROM match_players WHERE match_id = ? ORDER BY place');
    const rows: AdminMatch[] = matches.map((m) => ({
      id: m.id,
      roomCode: m.room_code,
      startedAt: m.started_at,
      endedAt: m.ended_at,
      winnerName: m.winner_name,
      rounds: m.rounds,
      players: (playersStmt.all(m.id) as { user_id: string | null; name: string; is_bot: number; place: number; net_worth: number; gems: number; xp: number }[]).map((p) => ({
        userId: p.user_id,
        name: p.name,
        isBot: !!p.is_bot,
        place: p.place,
        netWorth: p.net_worth,
        gems: p.gems,
        xp: p.xp,
      })),
    }));
    res.json({ rows, total, page: p, pageSize: ps });
  });

  // --- catalog
  r.get('/items', staff('view'), (_req, res) => {
    const sales = new Map(
      (db.prepare('SELECT item_id, COUNT(*) AS n FROM purchases GROUP BY item_id').all() as { item_id: string; n: number }[]).map((x) => [x.item_id, Number(x.n)]),
    );
    const owners = new Map(
      (db.prepare('SELECT item_id, COUNT(*) AS n FROM inventory GROUP BY item_id').all() as { item_id: string; n: number }[]).map((x) => [x.item_id, Number(x.n)]),
    );
    res.json({ items: allItems().map((i) => ({ ...i, sales: sales.get(i.id) ?? 0, owners: owners.get(i.id) ?? 0 })) });
  });

  r.post('/items', staff('manage'), (req, res) => {
    const parsed = ItemSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, `Invalid item: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    const input = parsed.data;
    const why = validateData(input.category, input.data);
    if (why) return bad(res, why);
    if (!urlOk(input.modelUrl, 'models') || !urlOk(input.imageUrl, 'images')) return bad(res, 'Upload files through the panel');
    if (input.category === 'token' && !input.modelUrl) return bad(res, 'Upload a .glb model for the miniature');
    if (input.category === 'emote' && !input.glyph && !input.imageUrl) return bad(res, 'Emotes need an emoji or an image');
    const item = createItem(input);
    audit(req, res, 'item.create', 'item', item.id, { name: item.name, category: item.category, price: item.price });
    catalogChanged();
    res.json({ item });
  });

  r.patch('/items/:id', staff('manage'), (req, res) => {
    const id = String(req.params.id);
    const cur = getItem(id);
    if (!cur) return bad(res, 'Item not found', 404);
    const parsed = ItemSchema.partial().safeParse(req.body);
    if (!parsed.success) return bad(res, `Invalid item: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    const patch = parsed.data;
    if (patch.data !== undefined) {
      const why = validateData(cur.category, patch.data);
      if (why) return bad(res, why);
    }
    if (!urlOk(patch.modelUrl, 'models') || !urlOk(patch.imageUrl, 'images')) return bad(res, 'Upload files through the panel');
    const { category: _c, id: _i, ...rest } = patch;
    const item = updateItem(id, rest);
    audit(req, res, 'item.update', 'item', id, { fields: Object.keys(rest), price: patch.price, active: patch.active });
    catalogChanged();
    res.json({ item });
  });

  r.delete('/items/:id', staff('manage'), (req, res) => {
    const id = String(req.params.id);
    const result = deleteItem(id);
    if (result === 'missing') return bad(res, 'Item not found', 404);
    audit(req, res, `item.${result}`, 'item', id);
    catalogChanged();
    res.json({ result });
  });

  r.post('/uploads', staff('manage'), express.raw({ type: () => true, limit: '8mb' }), (req, res) => {
    const kind = str(req.query.kind) === 'model' ? 'model' : 'image';
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length < 16) return bad(res, 'Empty upload');
    let ext = '';
    if (kind === 'model') {
      if (buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2) return bad(res, 'Only binary glTF 2.0 (.glb) models are supported');
      ext = 'glb';
    } else {
      const sig = buf.subarray(0, 12);
      if (sig[0] === 0x89 && sig.toString('ascii', 1, 4) === 'PNG') ext = 'png';
      else if (sig[0] === 0xff && sig[1] === 0xd8) ext = 'jpg';
      else if (sig.toString('ascii', 0, 4) === 'RIFF' && sig.toString('ascii', 8, 12) === 'WEBP') ext = 'webp';
      else if (sig.toString('ascii', 0, 3) === 'GIF') ext = 'gif';
      else return bad(res, 'Images must be PNG, JPG, WebP or GIF');
      if (buf.length > 2 * 1024 * 1024) return bad(res, 'Images must be under 2 MB');
    }
    const name = `${randomUUID()}.${ext}`;
    const dir = kind === 'model' ? 'models' : 'images';
    writeFileSync(path.join(UPLOAD_DIR, dir, name), buf);
    const url = `/uploads/${dir}/${name}`;
    audit(req, res, 'upload', kind, url, { bytes: buf.length });
    res.json({ url, bytes: buf.length });
  });

  r.get('/packs', staff('manage'), (_req, res) => {
    const sold = new Map(
      (db.prepare("SELECT pack_id, COUNT(*) AS n, SUM(amount_cents) AS cents FROM payments WHERE status = 'paid' GROUP BY pack_id").all() as { pack_id: string; n: number; cents: number }[]).map(
        (x) => [x.pack_id, { sold: Number(x.n), revenueCents: Number(x.cents) }],
      ),
    );
    res.json({ packs: allPacks().map((p) => ({ ...p, ...(sold.get(p.id) ?? { sold: 0, revenueCents: 0 }) })) });
  });

  r.post('/packs', staff('manage'), (req, res) => {
    const parsed = PackSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, `Invalid pack: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    const pack = createPack(parsed.data);
    audit(req, res, 'pack.create', 'pack', pack.id, parsed.data);
    catalogChanged();
    res.json({ pack });
  });

  r.patch('/packs/:id', staff('manage'), (req, res) => {
    const parsed = PackSchema.partial().safeParse(req.body);
    if (!parsed.success) return bad(res, `Invalid pack: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    const pack = updatePack(String(req.params.id), parsed.data);
    if (!pack) return bad(res, 'Pack not found', 404);
    audit(req, res, 'pack.update', 'pack', pack.id, parsed.data);
    catalogChanged();
    res.json({ pack });
  });

  r.delete('/packs/:id', staff('manage'), (req, res) => {
    if (!deletePack(String(req.params.id))) return bad(res, 'Pack not found', 404);
    audit(req, res, 'pack.delete', 'pack', String(req.params.id));
    catalogChanged();
    res.json({ ok: true });
  });

  // --- payments
  const paymentQuery = (req: Request) => ({
    status: str(req.query.status) || undefined,
    provider: str(req.query.provider) || undefined,
    q: str(req.query.q) || undefined,
    from: Number(req.query.from) || undefined,
    to: Number(req.query.to) || undefined,
  });

  r.get('/payments', staff('manage'), (req, res) => {
    res.json({ ...listPayments({ ...paymentQuery(req), page: page(req), pageSize: pageSize(req) }), page: page(req), pageSize: pageSize(req) });
  });

  r.get('/payments.csv', staff('manage'), (req, res) => {
    const { rows } = listPayments({ ...paymentQuery(req), page: 0, pageSize: 100_000 });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['id', 'created', 'user', 'pack', 'gems', 'amount', 'currency', 'status', 'provider', 'reference'].join(',')];
    for (const p of rows) {
      lines.push(
        [p.id, new Date(p.createdAt).toISOString(), p.username, p.packName, p.gems, (p.amountCents / 100).toFixed(2), p.currency, p.status, p.provider, p.providerRef ?? ''].map(esc).join(','),
      );
    }
    audit(req, res, 'payments.export', null, null, { rows: rows.length });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="payments-${utcDay()}.csv"`);
    res.send(lines.join('\n'));
  });

  r.post('/payments/:id/refund', staff('manage'), async (req, res) => {
    const id = String(req.params.id);
    const result = await refundPayment(id);
    if (!result.ok) return bad(res, result.error);
    audit(req, res, 'payment.refund', 'payment', id);
    res.json({ ok: true });
  });

  r.post('/payments/:id/mark-paid', staff('manage'), (req, res) => {
    const id = String(req.params.id);
    if (!markPaidManually(id)) return bad(res, 'Only pending payments can be marked as paid');
    audit(req, res, 'payment.markPaid', 'payment', id);
    res.json({ ok: true });
  });

  // --- reports
  r.get('/reports', staff('moderate'), (req, res) => {
    const status = str(req.query.status) || null;
    res.json({ ...listReports(status, page(req), pageSize(req)), page: page(req), pageSize: pageSize(req) });
  });

  r.get('/reports/:id', staff('moderate'), (req, res) => {
    const report = getReport(String(req.params.id));
    if (!report) return bad(res, 'Report not found', 404);
    res.json({ report });
  });

  r.patch('/reports/:id', staff('moderate'), (req, res) => {
    const id = String(req.params.id);
    const status = ['open', 'resolved', 'dismissed'].includes(req.body?.status) ? req.body.status : null;
    if (!status) return bad(res, 'Pick a status');
    if (!handleReport(id, status, str(req.body?.resolution).slice(0, 1000) || null, me(res).id)) return bad(res, 'Report not found', 404);
    audit(req, res, `report.${status}`, 'report', id, { resolution: str(req.body?.resolution) });
    res.json({ report: getReport(id) });
  });

  // --- bans
  r.get('/bans', staff('moderate'), (req, res) => {
    res.json({ bans: listBans(str(req.query.all) !== '1'), ipBans: listIpBans() });
  });

  r.post('/ip-bans', staff('moderate'), (req, res) => {
    const ip = normalizeIp(str(req.body?.ip));
    if (!ip || ip.length < 3) return bad(res, 'Enter an IP address');
    if (ip === ipOf(req)) return bad(res, 'That is your own IP address');
    const hours = req.body?.hours === null || req.body?.hours === undefined ? null : Number(req.body.hours);
    banIp(ip, str(req.body?.reason).slice(0, 300) || 'Abuse', hours === null ? null : hours * 3_600_000, me(res).id);
    audit(req, res, 'ip.ban', 'ip', ip, { hours });
    res.json({ ipBans: listIpBans() });
  });

  r.delete('/ip-bans/:ip', staff('moderate'), (req, res) => {
    unbanIp(String(req.params.ip));
    audit(req, res, 'ip.unban', 'ip', String(req.params.ip));
    res.json({ ipBans: listIpBans() });
  });

  // --- chat
  r.get('/chat', staff('moderate'), (req, res) => {
    const userQuery = str(req.query.user);
    const user = userQuery ? (getUser(userQuery) ?? (db.prepare('SELECT * FROM users WHERE username = ?').get(userQuery) as UserRow | undefined)) : undefined;
    if (userQuery && !user) return res.json({ rows: [], total: 0, page: 0, pageSize: 50 });
    const result = searchChat({ q: str(req.query.q) || undefined, userId: user?.id, room: str(req.query.room) || undefined, page: page(req), pageSize: pageSize(req, 50) });
    res.json({ ...result, page: page(req), pageSize: pageSize(req, 50) });
  });

  // --- audit & settings & outbox
  r.get('/audit', staff('manage'), (req, res) => {
    const p = page(req);
    const ps = pageSize(req, 50);
    const q = str(req.query.q);
    const w = q ? 'WHERE a.action LIKE ? OR u.username LIKE ? OR a.target_id = ?' : '';
    const args = q ? [`%${q}%`, `%${q}%`, q] : [];
    const from = 'FROM audit_log a LEFT JOIN users u ON u.id = a.admin_id';
    const total = (db.prepare(`SELECT COUNT(*) AS n ${from} ${w}`).get(...args) as { n: number }).n;
    const rows = (
      db
        .prepare(`SELECT a.*, u.username AS admin_name ${from} ${w} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`)
        .all(...args, ps, p * ps) as { id: number; admin_name: string | null; action: string; target_type: string | null; target_id: string | null; details: string | null; ip: string | null; created_at: number }[]
    ).map(
      (a): AuditEntry => ({
        id: a.id,
        adminName: a.admin_name ?? 'system',
        action: a.action,
        targetType: a.target_type,
        targetId: a.target_id,
        details: a.details,
        ip: a.ip,
        createdAt: a.created_at,
      }),
    );
    res.json({ rows, total, page: p, pageSize: ps });
  });

  r.get('/settings', staff('view'), (_req, res) => {
    res.json({ settings: getSettings() });
  });

  r.put('/settings', staff('manage'), (req, res) => {
    const body = (req.body ?? {}) as Partial<ServerSettings>;
    const patch: Partial<ServerSettings> = {};
    if (body.economy) {
      const e = body.economy;
      const num = (v: unknown, min: number, max: number) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Number(v))) : undefined);
      const arr = (v: unknown) => (Array.isArray(v) ? v.slice(0, 8).map((x) => Math.max(0, Math.floor(Number(x) || 0))) : undefined);
      patch.economy = {
        ...getSettings().economy,
        ...Object.fromEntries(
          Object.entries({
            startingGems: num(e.startingGems, 0, 1_000_000),
            dailyReward: num(e.dailyReward, 0, 1_000_000),
            placeGems: arr(e.placeGems),
            placeXp: arr(e.placeXp),
            botGameFactor: num(e.botGameFactor, 0, 1),
            featuredDiscount: num(e.featuredDiscount, 0, 0.9),
            minTurnsForRewards: num(e.minTurnsForRewards, 0, 1000),
          }).filter(([, v]) => v !== undefined),
        ),
      };
    }
    if (body.features) {
      const f = body.features;
      patch.features = {
        ...getSettings().features,
        ...Object.fromEntries(
          Object.entries({
            registrationOpen: typeof f.registrationOpen === 'boolean' ? f.registrationOpen : undefined,
            guestPlay: typeof f.guestPlay === 'boolean' ? f.guestPlay : undefined,
            chatEnabled: typeof f.chatEnabled === 'boolean' ? f.chatEnabled : undefined,
            maintenance: typeof f.maintenance === 'boolean' ? f.maintenance : undefined,
            maintenanceMessage: typeof f.maintenanceMessage === 'string' ? f.maintenanceMessage.slice(0, 300) : undefined,
          }).filter(([, v]) => v !== undefined),
        ),
      };
    }
    if (body.announcement) {
      const a = body.announcement;
      patch.announcement = {
        text: typeof a.text === 'string' ? a.text.slice(0, 300) : getSettings().announcement.text,
        level: ['info', 'warning', 'success'].includes(a.level) ? a.level : 'info',
        active: !!a.active,
      };
    }
    if (body.shop) {
      const s = body.shop;
      patch.shop = {
        featuredOverride: Array.isArray(s.featuredOverride) ? s.featuredOverride.filter((id) => typeof id === 'string' && getItem(id)).slice(0, 8) : getSettings().shop.featuredOverride,
        featuredCount: Number.isFinite(s.featuredCount) ? Math.min(8, Math.max(1, Math.floor(s.featuredCount))) : getSettings().shop.featuredCount,
      };
    }
    const next = updateSettings(patch, me(res).id);
    audit(req, res, 'settings.update', 'settings', Object.keys(patch).join(','), patch);
    getIO().emit('announcement', next.announcement.active && next.announcement.text ? next.announcement : null);
    catalogChanged();
    res.json({ settings: next });
  });

  // --- panel access (the code itself is only ever compared against its hash)
  r.get('/access', staff('manage'), (_req, res) => {
    res.json({ sessions: panelSessionCount(), fromEnv: !!process.env.ADMIN_CODE_HASH?.trim() });
  });

  r.post('/access/code', staff('manage'), (req, res) => {
    if (process.env.ADMIN_CODE_HASH?.trim()) return bad(res, 'This server reads the code from ADMIN_CODE_HASH — change it there');
    const current = String(req.body?.current ?? '');
    const next = String(req.body?.next ?? '');
    if (!checkCode(current)) return bad(res, 'Your current code isn’t right', 403);
    const problem = codeProblem(next);
    if (problem) return bad(res, problem);
    if (next === current) return bad(res, 'Pick a different code');
    setAccessCode(next); // signs out every panel session…
    setPanelCookie(req, res, openSession(ipOf(req), req.get('user-agent'))); // …except this browser
    audit(req, res, 'panel.codeChanged', null, null);
    res.json({ ok: true });
  });

  r.post('/access/sessions/revoke', staff('manage'), (req, res) => {
    const n = closeOtherSessions(panelToken(req));
    audit(req, res, 'panel.revokeSessions', null, null, { sessions: n });
    res.json({ ok: true, revoked: n });
  });

  r.get('/outbox', staff('manage'), (req, res) => {
    const p = page(req);
    const ps = pageSize(req, 25);
    const total = (db.prepare('SELECT COUNT(*) AS n FROM outbox').get() as { n: number }).n;
    const rows = (
      db.prepare('SELECT * FROM outbox ORDER BY created_at DESC LIMIT ? OFFSET ?').all(ps, p * ps) as {
        id: number;
        to_email: string;
        subject: string;
        body: string;
        created_at: number;
        sent_at: number | null;
        error: string | null;
      }[]
    ).map((m): OutboxMail => ({ id: m.id, to: m.to_email, subject: m.subject, body: m.body, createdAt: m.created_at, sentAt: m.sent_at, error: m.error }));
    res.json({ rows, total, page: p, pageSize: ps, smtp: mailConfigured() });
  });

  r.use((_req, res) => bad(res, 'Not found', 404));
  return r;
}
