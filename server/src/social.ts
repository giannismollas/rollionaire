import { db, transaction } from './db';
import { emitToUser, presenceOf } from './hub';
import { equippedOf, getUser, getUserByName, getUserByPublicId, isBanned, type UserRow } from './users';
import { normalizePublicId } from '@shared/ids';
import { levelFromXp } from '@shared/cosmetics';
import type { FriendEntry, FriendsPayload, LeaderboardEntry } from '@shared/protocol';

function entry(row: UserRow): FriendEntry {
  return {
    id: row.id,
    publicId: row.public_id ?? '',
    username: row.username,
    level: levelFromXp(row.xp),
    avatarColor: row.avatar_color,
    token: equippedOf(row).token,
    presence: presenceOf(row.id),
  };
}

export function friendIds(userId: string): string[] {
  return (db.prepare('SELECT friend_id FROM friends WHERE user_id = ?').all(userId) as { friend_id: string }[]).map((r) => r.friend_id);
}

export function areFriends(a: string, b: string): boolean {
  return !!db.prepare('SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?').get(a, b);
}

export function listFriends(userId: string): FriendsPayload {
  const rows = (sql: string) => db.prepare(sql).all(userId) as unknown as UserRow[];
  const order = { playing: 0, lobby: 1, online: 2, offline: 3 } as const;
  const friends = rows('SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ?')
    .map(entry)
    .sort((a, b) => order[a.presence.status] - order[b.presence.status] || a.username.localeCompare(b.username));
  const incoming = rows('SELECT u.* FROM friend_requests r JOIN users u ON u.id = r.from_id WHERE r.to_id = ? ORDER BY r.created_at DESC').map(entry);
  const outgoing = rows('SELECT u.* FROM friend_requests r JOIN users u ON u.id = r.to_id WHERE r.from_id = ? ORDER BY r.created_at DESC').map(entry);
  return { friends, incoming, outgoing };
}

function makeFriends(a: string, b: string): void {
  const now = Date.now();
  transaction(() => {
    db.prepare('DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').run(a, b, b, a);
    db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(a, b, now);
    db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(b, a, now);
  });
}

/**
 * `query` is a username or a player ID. "#K7Q2XM" is always an ID; without the "#" a matching
 * username wins (usernames can look like IDs), then the ID.
 */
export function sendFriendRequest(fromId: string, query: string): { ok: true; message: string } | { ok: false; error: string } {
  const q = query.trim();
  const asId = normalizePublicId(q);
  const found = (q.startsWith('#') ? undefined : getUserByName(q)) ?? (asId ? getUserByPublicId(asId) : undefined);
  const target = found && !isBanned(found) ? found : undefined;
  if (!target) return { ok: false, error: asId ? `No player with the name or ID ${q}` : 'No player with that name' };
  if (target.id === fromId) return { ok: false, error: 'You cannot add yourself' };
  if (areFriends(fromId, target.id)) return { ok: false, error: 'You are already friends' };
  const reverse = db.prepare('SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?').get(target.id, fromId);
  if (reverse) {
    makeFriends(fromId, target.id);
    emitToUser(target.id, 'friends:changed');
    return { ok: true, message: `You and ${target.username} are now friends` };
  }
  db.prepare('INSERT OR IGNORE INTO friend_requests (from_id, to_id, created_at) VALUES (?, ?, ?)').run(fromId, target.id, Date.now());
  const from = getUser(fromId);
  emitToUser(target.id, 'friends:changed');
  emitToUser(target.id, 'toast', { kind: 'info', text: `${from?.username ?? 'Someone'} sent you a friend request` });
  return { ok: true, message: `Friend request sent to ${target.username}` };
}

export function respondFriendRequest(userId: string, fromId: string, accept: boolean): boolean {
  const exists = db.prepare('SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?').get(fromId, userId);
  if (!exists) return false;
  if (accept) makeFriends(userId, fromId);
  else db.prepare('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?').run(fromId, userId);
  emitToUser(fromId, 'friends:changed');
  return true;
}

export function removeFriend(userId: string, otherId: string): void {
  db.prepare('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(userId, otherId, otherId, userId);
  db.prepare('DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').run(userId, otherId, otherId, userId);
  emitToUser(otherId, 'friends:changed');
}

/** Tell online friends that this user's presence changed. */
export function broadcastPresence(userId: string): void {
  const presence = presenceOf(userId);
  for (const f of friendIds(userId)) emitToUser(f, 'presence', { userId, presence });
}

export function leaderboard(): LeaderboardEntry[] {
  const rows = db
    .prepare('SELECT * FROM users WHERE games_played > 0 ORDER BY games_won DESC, xp DESC, created_at ASC LIMIT 50')
    .all() as unknown as UserRow[];
  return rows.map((r, i) => ({
    rank: i + 1,
    id: r.id,
    username: r.username,
    level: levelFromXp(r.xp),
    avatarColor: r.avatar_color,
    token: equippedOf(r).token,
    wins: r.games_won,
    games: r.games_played,
  }));
}
