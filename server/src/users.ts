import { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { PUBLIC_ID_CHARS, PUBLIC_ID_LENGTH } from '@shared/ids';
import { db, inTransaction, transaction } from './db';
import { getSettings } from './settings';
import { freeItemIds, getItem, priceOf } from './catalog';
import { DAILY_COOLDOWN_MS, DEFAULT_EQUIPPED, OPTIONAL_SLOTS, levelFromXp, utcDay, type EquipSlot } from '@shared/cosmetics';
import { PLAYER_COLORS } from '@shared/brand';
import type { Equipped, PublicProfile, Role, UserPublic } from '@shared/protocol';
import type { Cosmetics } from '@shared/types';

export interface UserRow {
  id: string;
  username: string;
  email: string | null;
  pass_hash: string | null;
  is_guest: number;
  gems: number;
  xp: number;
  avatar_color: string;
  equipped: string;
  games_played: number;
  games_won: number;
  last_daily: number;
  created_at: number;
  last_seen: number;
  role: Role;
  email_verified: number;
  ban_until: number;
  ban_reason: string | null;
  muted_until: number;
  last_ip: string | null;
  notes: string;
  spent_cents: number;
  /** Shareable player ID (see shared/ids.ts). Only null for a moment on old rows, until the startup backfill. */
  public_id: string | null;
}

const SESSION_TTL = 60 * 24 * 60 * 60 * 1000;
export const PERMANENT = 8_640_000_000_000_000; // max JS date

export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------- passwords & sessions

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const [algo, saltHex, hashHex] = stored.split('$');
  if (algo !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

export function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

export function createSession(userId: string): string {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(token, userId, now, now + SESSION_TTL);
  return token;
}

export function deleteSession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function revokeSessions(userId: string, exceptToken?: string): number {
  const r = exceptToken
    ? db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(userId, exceptToken)
    : db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return Number(r.changes);
}

export function sessionCount(userId: string): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?').get(userId, Date.now()) as { n: number }).n;
}

/** Look up a session (does not check bans — callers decide how to respond). */
export function userFromToken(token: unknown, ip?: string | null): UserRow | undefined {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return undefined;
  const row = db
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?')
    .get(token, Date.now()) as UserRow | undefined;
  if (row) touch(row.id, ip ?? null);
  return row;
}

const lastTouch = new Map<string, number>();

/** last_seen / last_ip / daily-active bookkeeping (throttled per user). */
export function touch(userId: string, ip: string | null): void {
  const now = Date.now();
  if (now - (lastTouch.get(userId) ?? 0) < 30_000) return;
  lastTouch.set(userId, now);
  if (ip) db.prepare('UPDATE users SET last_seen = ?, last_ip = ? WHERE id = ?').run(now, ip, userId);
  else db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, userId);
  db.prepare('INSERT OR IGNORE INTO activity_daily (day, user_id) VALUES (?, ?)').run(utcDay(new Date(now)), userId);
}

export function isBanned(row: Pick<UserRow, 'ban_until'>): boolean {
  return row.ban_until > Date.now();
}

export function banMessage(row: Pick<UserRow, 'ban_until' | 'ban_reason'>): string {
  const until = row.ban_until >= PERMANENT ? 'permanently' : `until ${new Date(row.ban_until).toUTCString()}`;
  return `This account is banned ${until}.${row.ban_reason ? ` Reason: ${row.ban_reason}` : ''}`;
}

export function isStaff(row: Pick<UserRow, 'role'> | undefined): boolean {
  return !!row && (row.role === 'admin' || row.role === 'moderator');
}

// ---------------------------------------------------------------- users

export function getUser(id: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export function getUserByName(username: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;
}

/** Look up by an already-normalized player ID (normalizePublicId from shared/ids). */
export function getUserByPublicId(publicId: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE public_id = ?').get(publicId) as UserRow | undefined;
}

/** A random player ID nobody has yet. */
export function newPublicId(): string {
  const taken = db.prepare('SELECT 1 FROM users WHERE public_id = ?');
  for (;;) {
    let id = '';
    for (let i = 0; i < PUBLIC_ID_LENGTH; i++) id += PUBLIC_ID_CHARS[randomInt(PUBLIC_ID_CHARS.length)];
    if (!taken.get(id)) return id;
  }
}

/** Give every account created before player IDs existed its own ID. Cheap no-op once done. */
export function backfillPublicIds(): number {
  const missing = db.prepare('SELECT id FROM users WHERE public_id IS NULL').all() as { id: string }[];
  if (!missing.length) return 0;
  const set = db.prepare('UPDATE users SET public_id = ? WHERE id = ?');
  transaction(() => {
    for (const { id } of missing) set.run(newPublicId(), id);
  });
  return missing.length;
}

export function getUserByLogin(login: string): UserRow | undefined {
  const l = login.trim();
  return (getUserByName(l) ?? (EMAIL_RE.test(l) ? (db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE AND is_guest = 0').get(l) as UserRow | undefined) : undefined)) as
    | UserRow
    | undefined;
}

export function usernameTaken(username: string, exceptId?: string): boolean {
  const row = db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: string } | undefined;
  return !!row && row.id !== exceptId;
}

export function emailTaken(email: string, exceptId?: string): boolean {
  const row = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE AND is_guest = 0').get(email) as { id: string } | undefined;
  return !!row && row.id !== exceptId;
}

export function inventoryOf(userId: string): string[] {
  return (db.prepare('SELECT item_id FROM inventory WHERE user_id = ? ORDER BY acquired_at').all(userId) as { item_id: string }[]).map((r) => r.item_id);
}

export function owns(userId: string, itemId: string): boolean {
  const item = getItem(itemId);
  if (item?.free) return true;
  return !!db.prepare('SELECT 1 FROM inventory WHERE user_id = ? AND item_id = ?').get(userId, itemId);
}

export function equippedOf(row: Pick<UserRow, 'equipped'>): Equipped {
  let parsed: Partial<Equipped> = {};
  try {
    parsed = JSON.parse(row.equipped) as Partial<Equipped>;
  } catch {
    /* defaults */
  }
  return { ...DEFAULT_EQUIPPED, ...parsed };
}

export function cosmeticsOf(row: Pick<UserRow, 'equipped'>): Cosmetics {
  const e = equippedOf(row);
  return { trail: e.trail, celebration: e.celebration, title: e.title, frame: e.frame };
}

export function toPublic(row: UserRow): UserPublic {
  const inventory = new Set(inventoryOf(row.id));
  for (const id of freeItemIds()) inventory.add(id);
  return {
    id: row.id,
    publicId: row.public_id ?? '',
    username: row.username,
    isGuest: !!row.is_guest,
    hasEmail: !!row.email,
    email: row.email,
    emailVerified: !!row.email_verified,
    role: row.role ?? 'player',
    mutedUntil: row.muted_until ?? 0,
    level: levelFromXp(row.xp),
    xp: row.xp,
    gems: row.gems,
    avatarColor: row.avatar_color,
    equipped: equippedOf(row),
    inventory: [...inventory],
    stats: { games: row.games_played, wins: row.games_won },
    dailyReadyAt: row.last_daily + DAILY_COOLDOWN_MS,
    createdAt: row.created_at,
  };
}

/** Every gem change goes through here so the economy is auditable. */
export function addGems(userId: string, delta: number, reason: string, ref: string | null = null): void {
  if (!delta) return;
  inTransaction(() => {
    db.prepare('UPDATE users SET gems = MAX(0, gems + ?) WHERE id = ?').run(delta, userId);
    db.prepare('INSERT INTO gem_ledger (user_id, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?)').run(userId, delta, reason, ref, Date.now());
  });
}

export function createUser(opts: { username: string; passHash: string | null; isGuest: boolean; email?: string | null; role?: Role; gems?: number }): UserRow {
  const id = randomUUID();
  const now = Date.now();
  const color = PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)].id;
  const gems = opts.gems ?? getSettings().economy.startingGems;
  transaction(() => {
    db.prepare(
      `INSERT INTO users (id, public_id, username, email, pass_hash, is_guest, gems, xp, avatar_color, equipped, created_at, last_seen, role)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)`,
    ).run(id, newPublicId(), opts.username, opts.email ?? null, opts.passHash, opts.isGuest ? 1 : 0, color, JSON.stringify(DEFAULT_EQUIPPED), now, now, opts.role ?? 'player');
    addGems(id, gems, 'signup');
  });
  return getUser(id)!;
}

export function uniqueGuestName(): string {
  const adjectives = ['Lucky', 'Swift', 'Bold', 'Sly', 'Jolly', 'Cosmic', 'Golden', 'Mighty', 'Clever', 'Fuzzy', 'Brave', 'Witty'];
  const nouns = ['Tycoon', 'Mogul', 'Roller', 'Banker', 'Baron', 'Dealer', 'Broker', 'Landlord', 'Hustler', 'Magnate'];
  for (let i = 0; i < 50; i++) {
    const name = `${adjectives[Math.floor(Math.random() * adjectives.length)]}${nouns[Math.floor(Math.random() * nouns.length)]}${Math.floor(Math.random() * 90 + 10)}`;
    if (name.length <= 16 && !usernameTaken(name)) return name;
  }
  return `Guest${randomBytes(3).toString('hex')}`;
}

export function upgradeGuest(userId: string, username: string, passHash: string, email: string | null): void {
  db.prepare('UPDATE users SET username = ?, pass_hash = ?, email = ?, is_guest = 0, email_verified = 0 WHERE id = ?').run(username, passHash, email, userId);
}

export function setPassword(userId: string, passHash: string): void {
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(passHash, userId);
}

export function setEmail(userId: string, email: string | null): void {
  db.prepare('UPDATE users SET email = ?, email_verified = 0 WHERE id = ?').run(email, userId);
}

export function setAvatarColor(userId: string, color: string): void {
  db.prepare('UPDATE users SET avatar_color = ? WHERE id = ?').run(color, userId);
}

export function setEquipped(userId: string, equipped: Equipped): void {
  db.prepare('UPDATE users SET equipped = ? WHERE id = ?').run(JSON.stringify(equipped), userId);
}

export function equipItem(userId: string, itemId: string): { ok: true } | { ok: false; error: string } {
  const row = getUser(userId);
  const item = getItem(itemId);
  if (!row || !item) return { ok: false, error: 'Unknown item' };
  if (item.category === 'emote') return { ok: false, error: 'Emotes are used in game, not equipped' };
  if (!owns(userId, itemId)) return { ok: false, error: 'You do not own that item yet' };
  const eq = equippedOf(row);
  (eq as unknown as Record<string, string | null>)[item.category] = itemId;
  setEquipped(userId, eq);
  return { ok: true };
}

export function unequipSlot(userId: string, slot: EquipSlot): { ok: true } | { ok: false; error: string } {
  const row = getUser(userId);
  if (!row) return { ok: false, error: 'Unknown user' };
  if (!OPTIONAL_SLOTS.includes(slot)) return { ok: false, error: 'That slot always needs an item' };
  const eq = equippedOf(row);
  (eq as unknown as Record<string, string | null>)[slot] = null;
  setEquipped(userId, eq);
  return { ok: true };
}

export function grantItem(userId: string, itemId: string): boolean {
  const r = db.prepare('INSERT OR IGNORE INTO inventory (user_id, item_id, acquired_at) VALUES (?, ?, ?)').run(userId, itemId, Date.now());
  return Number(r.changes) > 0;
}

export function revokeItem(userId: string, itemId: string): boolean {
  const r = db.prepare('DELETE FROM inventory WHERE user_id = ? AND item_id = ?').run(userId, itemId);
  // unequip it if needed
  const row = getUser(userId);
  if (row) {
    const eq = equippedOf(row) as unknown as Record<string, string | null>;
    let changed = false;
    for (const [slot, id] of Object.entries(eq)) {
      if (id === itemId) {
        eq[slot] = (DEFAULT_EQUIPPED as unknown as Record<string, string | null>)[slot];
        changed = true;
      }
    }
    if (changed) setEquipped(userId, eq as unknown as Equipped);
  }
  return Number(r.changes) > 0;
}

export function purchase(userId: string, itemId: string): { ok: true; price: number } | { ok: false; error: string } {
  return transaction(() => {
    const row = getUser(userId);
    const item = getItem(itemId);
    if (!row) return { ok: false as const, error: 'Unknown user' };
    if (!item || !item.active) return { ok: false as const, error: 'That item is not for sale' };
    if (owns(userId, itemId)) return { ok: false as const, error: 'You already own this item' };
    const price = priceOf(itemId);
    if (row.gems < price) return { ok: false as const, error: 'Not enough gems' };
    addGems(userId, -price, 'purchase', itemId);
    db.prepare('INSERT INTO inventory (user_id, item_id, acquired_at) VALUES (?, ?, ?)').run(userId, itemId, Date.now());
    db.prepare('INSERT INTO purchases (user_id, item_id, price, created_at) VALUES (?, ?, ?, ?)').run(userId, itemId, price, Date.now());
    return { ok: true as const, price };
  });
}

export function claimDaily(userId: string): { ok: true; amount: number } | { ok: false; error: string } {
  return transaction(() => {
    const row = getUser(userId);
    if (!row) return { ok: false as const, error: 'Unknown user' };
    if (Date.now() < row.last_daily + DAILY_COOLDOWN_MS) return { ok: false as const, error: 'Your daily reward is not ready yet' };
    const amount = getSettings().economy.dailyReward;
    db.prepare('UPDATE users SET last_daily = ? WHERE id = ?').run(Date.now(), userId);
    addGems(userId, amount, 'daily');
    return { ok: true as const, amount };
  });
}

export function applyMatchRewards(userId: string, gems: number, xp: number, won: boolean, matchId: string): void {
  db.prepare('UPDATE users SET xp = xp + ?, games_played = games_played + 1, games_won = games_won + ? WHERE id = ?').run(xp, won ? 1 : 0, userId);
  addGems(userId, gems, 'match', matchId);
}

export function publicProfile(row: UserRow): PublicProfile {
  const recent = db
    .prepare(
      `SELECT m.id, m.ended_at AS endedAt, mp.place, mp.net_worth AS netWorth, mp.gems,
              (SELECT COUNT(*) FROM match_players x WHERE x.match_id = m.id) AS players,
              m.winner_name AS winnerName
       FROM match_players mp JOIN matches m ON m.id = mp.match_id
       WHERE mp.user_id = ? ORDER BY m.ended_at DESC LIMIT 10`,
    )
    .all(row.id) as unknown as PublicProfile['recent'];
  return {
    id: row.id,
    publicId: row.public_id ?? '',
    username: row.username,
    level: levelFromXp(row.xp),
    xp: row.xp,
    avatarColor: row.avatar_color,
    equipped: equippedOf(row),
    stats: { games: row.games_played, wins: row.games_won },
    createdAt: row.created_at,
    recent,
  };
}

/** Delete an account and everything that references it. */
export function deleteUser(userId: string): void {
  transaction(() => {
    for (const sql of [
      'DELETE FROM sessions WHERE user_id = ?',
      'DELETE FROM inventory WHERE user_id = ?',
      'DELETE FROM friends WHERE user_id = ? OR friend_id = ?',
      'DELETE FROM friend_requests WHERE from_id = ? OR to_id = ?',
      'DELETE FROM password_resets WHERE user_id = ?',
      'DELETE FROM email_verifications WHERE user_id = ?',
      'DELETE FROM activity_daily WHERE user_id = ?',
      'UPDATE match_players SET user_id = NULL WHERE user_id = ?',
      'DELETE FROM users WHERE id = ?',
    ]) {
      const n = (sql.match(/\?/g) ?? []).length;
      db.prepare(sql).run(...Array(n).fill(userId));
    }
  });
}
