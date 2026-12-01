import { randomUUID } from 'node:crypto';
import { db } from './db';
import { emitToUser, getIO, socketIdsOf } from './hub';
import { leaveRoom, roomOf } from './rooms';
import { getUser, PERMANENT, revokeSessions } from './users';
import { recentRoomChat, recentUserChat } from './chatlog';
import type { AdminBan, AdminReport, ChatLine, IpBan } from '@shared/admin';
import type { ReportReason } from '@shared/protocol';

// ---------------------------------------------------------------- bans

/** Ban a user: blocks login, revokes sessions, kicks them from rooms and live sockets. */
export function banUser(userId: string, reason: string, durationMs: number | null, by: string | null): void {
  const now = Date.now();
  const until = durationMs === null ? PERMANENT : now + durationMs;
  db.prepare('INSERT INTO bans (user_id, reason, created_at, expires_at, created_by) VALUES (?, ?, ?, ?, ?)').run(
    userId,
    reason,
    now,
    durationMs === null ? null : until,
    by,
  );
  db.prepare('UPDATE users SET ban_until = ?, ban_reason = ? WHERE id = ?').run(until, reason, userId);
  revokeSessions(userId);
  if (roomOf(userId)) leaveRoom(userId, 'A player was removed by a moderator.');
  emitToUser(userId, 'banned', { reason, until: durationMs === null ? null : until });
  disconnectUser(userId);
}

export function unbanUser(userId: string, by: string | null): void {
  const now = Date.now();
  db.prepare('UPDATE bans SET lifted_at = ?, lifted_by = ? WHERE user_id = ? AND lifted_at IS NULL AND (expires_at IS NULL OR expires_at > ?)').run(now, by, userId, now);
  db.prepare('UPDATE users SET ban_until = 0, ban_reason = NULL WHERE id = ?').run(userId);
}

export function disconnectUser(userId: string): void {
  const io = getIO();
  for (const id of socketIdsOf(userId)) io.sockets.sockets.get(id)?.disconnect(true);
}

export function muteUser(userId: string, minutes: number, reason: string): void {
  const until = Date.now() + Math.max(1, minutes) * 60_000;
  db.prepare('UPDATE users SET muted_until = ? WHERE id = ?').run(until, userId);
  emitToUser(userId, 'toast', { kind: 'error', text: `You have been muted for ${minutes} min${reason ? ` — ${reason}` : ''}` });
}

export function unmuteUser(userId: string): void {
  db.prepare('UPDATE users SET muted_until = 0 WHERE id = ?').run(userId);
}

interface BanRow {
  id: number;
  user_id: string;
  username: string | null;
  reason: string;
  created_at: number;
  expires_at: number | null;
  created_by_name: string | null;
  lifted_at: number | null;
  lifted_by_name: string | null;
}

function toBan(r: BanRow): AdminBan {
  const now = Date.now();
  return {
    id: r.id,
    userId: r.user_id,
    username: r.username ?? '(deleted)',
    reason: r.reason,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    createdByName: r.created_by_name ?? 'system',
    liftedAt: r.lifted_at,
    liftedByName: r.lifted_by_name,
    active: !r.lifted_at && (r.expires_at === null || r.expires_at > now),
  };
}

const BAN_SELECT = `SELECT b.*, u.username AS username, a.username AS created_by_name, l.username AS lifted_by_name
  FROM bans b LEFT JOIN users u ON u.id = b.user_id LEFT JOIN users a ON a.id = b.created_by LEFT JOIN users l ON l.id = b.lifted_by`;

export function listBans(activeOnly: boolean): AdminBan[] {
  const rows = db.prepare(`${BAN_SELECT} ORDER BY b.created_at DESC LIMIT 500`).all() as unknown as BanRow[];
  const bans = rows.map(toBan);
  return activeOnly ? bans.filter((b) => b.active) : bans;
}

export function bansOf(userId: string): AdminBan[] {
  return (db.prepare(`${BAN_SELECT} WHERE b.user_id = ? ORDER BY b.created_at DESC`).all(userId) as unknown as BanRow[]).map(toBan);
}

export function activeBanCount(): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM users WHERE ban_until > ?').get(Date.now()) as { n: number }).n;
}

// ---------------------------------------------------------------- IP bans

export function normalizeIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  return ip.replace(/^::ffff:/, '').trim().slice(0, 64) || null;
}

export function ipBanned(ip: string | null): boolean {
  if (!ip) return false;
  const row = db.prepare('SELECT expires_at FROM ip_bans WHERE ip = ?').get(ip) as { expires_at: number | null } | undefined;
  return !!row && (row.expires_at === null || row.expires_at > Date.now());
}

export function banIp(ip: string, reason: string, durationMs: number | null, by: string | null): void {
  db.prepare('INSERT OR REPLACE INTO ip_bans (ip, reason, created_at, expires_at, created_by) VALUES (?, ?, ?, ?, ?)').run(
    ip,
    reason,
    Date.now(),
    durationMs === null ? null : Date.now() + durationMs,
    by,
  );
}

export function unbanIp(ip: string): void {
  db.prepare('DELETE FROM ip_bans WHERE ip = ?').run(ip);
}

export function listIpBans(): IpBan[] {
  return (
    db
      .prepare('SELECT i.*, u.username AS created_by_name FROM ip_bans i LEFT JOIN users u ON u.id = i.created_by ORDER BY i.created_at DESC')
      .all() as unknown as { ip: string; reason: string; created_at: number; expires_at: number | null; created_by_name: string | null }[]
  ).map((r) => ({ ip: r.ip, reason: r.reason, createdAt: r.created_at, expiresAt: r.expires_at, createdByName: r.created_by_name ?? 'system' }));
}

// ---------------------------------------------------------------- reports

const REASONS: ReportReason[] = ['cheating', 'harassment', 'name', 'spam', 'other'];

export function createReport(reporterId: string, targetId: string, reason: string, details: string, roomCode: string | null): { ok: true } | { ok: false; error: string } {
  if (reporterId === targetId) return { ok: false, error: 'You cannot report yourself' };
  if (!getUser(targetId)) return { ok: false, error: 'That player no longer exists' };
  if (!REASONS.includes(reason as ReportReason)) return { ok: false, error: 'Pick a reason' };
  const recent = (db.prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND created_at > ?').get(reporterId, Date.now() - 3_600_000) as { n: number }).n;
  if (recent >= 6) return { ok: false, error: 'You have sent a lot of reports — please wait a bit' };
  const dup = db.prepare("SELECT 1 FROM reports WHERE reporter_id = ? AND target_id = ? AND status = 'open' AND created_at > ?").get(reporterId, targetId, Date.now() - 600_000);
  if (dup) return { ok: false, error: 'You already reported this player recently' };
  const chat: ChatLine[] = roomCode ? recentRoomChat(roomCode, 40) : recentUserChat(targetId, 25).reverse();
  db.prepare('INSERT INTO reports (id, reporter_id, target_id, room_code, reason, details, chat, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    `rep_${randomUUID().slice(0, 12)}`,
    reporterId,
    targetId,
    roomCode,
    reason,
    details.slice(0, 1000),
    JSON.stringify(chat),
    'open',
    Date.now(),
  );
  return { ok: true };
}

interface ReportRow {
  id: string;
  reporter_id: string;
  reporter_name: string | null;
  target_id: string;
  target_name: string | null;
  room_code: string | null;
  reason: string;
  details: string;
  chat: string | null;
  status: string;
  resolution: string | null;
  handled_by_name: string | null;
  created_at: number;
  handled_at: number | null;
}

const REPORT_SELECT = `SELECT r.*, a.username AS reporter_name, t.username AS target_name, h.username AS handled_by_name
  FROM reports r LEFT JOIN users a ON a.id = r.reporter_id LEFT JOIN users t ON t.id = r.target_id LEFT JOIN users h ON h.id = r.handled_by`;

function toReport(r: ReportRow): AdminReport {
  let chat: ChatLine[] = [];
  try {
    chat = r.chat ? (JSON.parse(r.chat) as ChatLine[]) : [];
  } catch {
    chat = [];
  }
  return {
    id: r.id,
    reporterId: r.reporter_id,
    reporterName: r.reporter_name ?? '(deleted)',
    targetId: r.target_id,
    targetName: r.target_name ?? '(deleted)',
    roomCode: r.room_code,
    reason: r.reason as ReportReason,
    details: r.details,
    chat,
    status: r.status as AdminReport['status'],
    resolution: r.resolution,
    handledByName: r.handled_by_name,
    createdAt: r.created_at,
    handledAt: r.handled_at,
  };
}

export function listReports(status: string | null, page: number, pageSize: number): { rows: AdminReport[]; total: number } {
  const w = status ? 'WHERE r.status = ?' : '';
  const args = status ? [status] : [];
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM reports r ${w}`).get(...args) as { n: number }).n;
  const rows = (db.prepare(`${REPORT_SELECT} ${w} ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT ? OFFSET ?`).all(...args, pageSize, page * pageSize) as unknown as ReportRow[]).map(
    toReport,
  );
  return { rows, total };
}

export function reportsAbout(userId: string): AdminReport[] {
  return (db.prepare(`${REPORT_SELECT} WHERE r.target_id = ? ORDER BY r.created_at DESC LIMIT 50`).all(userId) as unknown as ReportRow[]).map(toReport);
}

export function reportsBy(userId: string): AdminReport[] {
  return (db.prepare(`${REPORT_SELECT} WHERE r.reporter_id = ? ORDER BY r.created_at DESC LIMIT 50`).all(userId) as unknown as ReportRow[]).map(toReport);
}

export function getReport(id: string): AdminReport | undefined {
  const r = db.prepare(`${REPORT_SELECT} WHERE r.id = ?`).get(id) as ReportRow | undefined;
  return r ? toReport(r) : undefined;
}

export function handleReport(id: string, status: 'resolved' | 'dismissed' | 'open', resolution: string | null, by: string | null): boolean {
  const r = db
    .prepare('UPDATE reports SET status = ?, resolution = ?, handled_by = ?, handled_at = ? WHERE id = ?')
    .run(status, resolution, status === 'open' ? null : by, status === 'open' ? null : Date.now(), id);
  return Number(r.changes) > 0;
}

export function openReportCount(): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'").get() as { n: number }).n;
}

export function auditLog(adminId: string | null, action: string, targetType: string | null, targetId: string | null, details: unknown, ip: string | null): void {
  db.prepare('INSERT INTO audit_log (admin_id, action, target_type, target_id, details, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    adminId,
    action,
    targetType,
    targetId,
    details === undefined || details === null ? null : JSON.stringify(details).slice(0, 2000),
    ip,
    Date.now(),
  );
}
