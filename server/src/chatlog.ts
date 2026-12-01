import { db } from './db';
import type { ChatLine } from '@shared/admin';

const RETENTION_MS = 30 * 86_400_000;

export function logChat(roomCode: string, userId: string | null, username: string, text: string): void {
  db.prepare('INSERT INTO chat_log (room_code, user_id, username, text, at) VALUES (?, ?, ?, ?, ?)').run(roomCode, userId, username, text, Date.now());
}

interface ChatRow {
  id: number;
  room_code: string;
  user_id: string | null;
  username: string;
  text: string;
  at: number;
}

export function toChatLine(r: ChatRow): ChatLine {
  return { id: r.id, roomCode: r.room_code, userId: r.user_id, username: r.username, text: r.text, at: r.at };
}

export function recentRoomChat(roomCode: string, limit = 40): ChatLine[] {
  return (db.prepare('SELECT * FROM chat_log WHERE room_code = ? ORDER BY at DESC LIMIT ?').all(roomCode, limit) as unknown as ChatRow[]).map(toChatLine).reverse();
}

export function recentUserChat(userId: string, limit = 50): ChatLine[] {
  return (db.prepare('SELECT * FROM chat_log WHERE user_id = ? ORDER BY at DESC LIMIT ?').all(userId, limit) as unknown as ChatRow[]).map(toChatLine);
}

export function searchChat(opts: { q?: string; userId?: string; room?: string; page: number; pageSize: number }): { rows: ChatLine[]; total: number } {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.q) {
    where.push('text LIKE ?');
    args.push(`%${opts.q}%`);
  }
  if (opts.userId) {
    where.push('user_id = ?');
    args.push(opts.userId);
  }
  if (opts.room) {
    where.push('room_code = ?');
    args.push(opts.room.toUpperCase());
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM chat_log ${w}`).get(...args) as { n: number }).n;
  const rows = (db.prepare(`SELECT * FROM chat_log ${w} ORDER BY at DESC LIMIT ? OFFSET ?`).all(...args, opts.pageSize, opts.page * opts.pageSize) as unknown as ChatRow[]).map(toChatLine);
  return { rows, total };
}

setInterval(() => db.prepare('DELETE FROM chat_log WHERE at < ?').run(Date.now() - RETENTION_MS), 6 * 3_600_000).unref();
