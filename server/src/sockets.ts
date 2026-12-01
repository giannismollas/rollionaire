import { z } from 'zod';
import { getPlayer } from '@shared/rules';
import { getItem } from './catalog';
import { getSettings } from './settings';
import { ipBanned, normalizeIp } from './moderation';
import type { GameAction } from '@shared/types';
import { normalizePublicId } from '@shared/ids';
import { addSocket, emitToUser, getIO, presenceOf, removeSocket, setActivity, type IO } from './hub';
import {
  addBot,
  backToLobby,
  createRoom,
  invitePayload,
  joinRoom,
  kick,
  leaveRoom,
  listPublicRooms,
  onUserOffline,
  onUserOnline,
  quickMatch,
  roomOf,
  setColor,
  setReady,
  setToken,
  soloMatch,
  startGame,
  updateSettings,
} from './rooms';
import { areFriends, broadcastPresence } from './social';
import { banMessage, getUser, getUserByPublicId, isBanned, owns, userFromToken } from './users';

function socketIp(handshake: { address: string; headers: Record<string, string | string[] | undefined> }): string | null {
  const fwd = handshake.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0];
  return normalizeIp(first || handshake.address);
}

const Side = z.object({
  cash: z.number().int().min(0).max(1_000_000),
  tiles: z.array(z.number().int().min(0).max(39)).max(28),
  jailCards: z.number().int().min(0).max(2),
});

const ActionSchema: z.ZodType<GameAction> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('roll') }),
  z.object({ type: z.literal('buy') }),
  z.object({ type: z.literal('decline') }),
  z.object({ type: z.literal('bid'), amount: z.number().int().min(1).max(1_000_000) }),
  z.object({ type: z.literal('passAuction') }),
  z.object({ type: z.literal('endTurn') }),
  z.object({ type: z.literal('payJail') }),
  z.object({ type: z.literal('useJailCard') }),
  z.object({ type: z.literal('build'), tile: z.number().int().min(0).max(39) }),
  z.object({ type: z.literal('sell'), tile: z.number().int().min(0).max(39) }),
  z.object({ type: z.literal('mortgage'), tile: z.number().int().min(0).max(39) }),
  z.object({ type: z.literal('unmortgage'), tile: z.number().int().min(0).max(39) }),
  z.object({ type: z.literal('payDebt') }),
  z.object({ type: z.literal('bankrupt') }),
  z.object({ type: z.literal('proposeTrade'), toId: z.string().max(64), give: Side, take: Side }),
  z.object({ type: z.literal('acceptTrade'), tradeId: z.string().max(80) }),
  z.object({ type: z.literal('declineTrade'), tradeId: z.string().max(80) }),
  z.object({ type: z.literal('cancelTrade'), tradeId: z.string().max(80) }),
]) as z.ZodType<GameAction>;

/** Small per-user token bucket for chat / emotes. */
class Throttle {
  private hits = new Map<string, number[]>();
  constructor(
    private max: number,
    private windowMs: number,
  ) {}
  allow(key: string): boolean {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    return true;
  }
}

const chatThrottle = new Throttle(5, 5000);
const emoteThrottle = new Throttle(3, 4000);
const actionThrottle = new Throttle(25, 2000);
const inviteThrottle = new Throttle(12, 60_000);
/** "sender>target" → last invite time, so one person can't be spammed with pop-ups. */
const recentInvites = new Map<string, number>();
setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const [k, t] of recentInvites) if (t < cutoff) recentInvites.delete(k);
}, 60_000).unref?.();

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  // strip control characters, collapse whitespace
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

const safeAck = (ack: unknown) => (typeof ack === 'function' ? (ack as (r: unknown) => void) : () => {});

export function registerSockets(io: IO): void {
  io.use((socket, next) => {
    const ip = socketIp(socket.handshake);
    const user = userFromToken(socket.handshake.auth?.token, ip);
    if (!user) return next(new Error('unauthorized'));
    if (isBanned(user)) {
      const err = new Error('banned') as Error & { data?: unknown };
      err.data = { message: banMessage(user) };
      return next(err);
    }
    if (ipBanned(ip) && user.role === 'player') return next(new Error('banned'));
    socket.data.userId = user.id;
    next();
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    const first = addSocket(userId, socket.id);
    const user = getUser(userId);
    if (!user) {
      socket.disconnect(true);
      return;
    }

    // Resume any room membership (reconnects, refreshes, second tabs). This socket gets its
    // snapshot (with recent history) first; marking the seat connected then broadcasts to all.
    // Always tell the client where it stands — null clears stale UI after a server restart.
    const existing = roomOf(userId);
    socket.emit('room:state', existing ? existing.toState() : null);
    if (existing?.game) socket.emit('game:update', existing.game.snapshot());
    const room = onUserOnline(user);
    if (room) setActivity(userId, room.code, room.status === 'playing');
    if (first) broadcastPresence(userId);
    const announcement = getSettings().announcement;
    if (announcement.active && announcement.text) socket.emit('announcement', announcement);

    socket.on('room:create', (opts, ack) => {
      const u = getUser(userId);
      if (!u) return;
      const r = createRoom(u, typeof opts === 'object' && opts ? opts : {});
      safeAck(ack)({ ok: true, data: { code: r.code } });
    });

    socket.on('room:join', (code, ack) => {
      const u = getUser(userId);
      if (!u) return;
      safeAck(ack)(joinRoom(u, String(code ?? '')));
    });

    socket.on('room:quick', (ack) => {
      const u = getUser(userId);
      if (!u) return;
      safeAck(ack)(quickMatch(u));
    });

    socket.on('room:solo', (ack) => {
      const u = getUser(userId);
      if (!u) return;
      safeAck(ack)(soloMatch(u));
    });

    socket.on('room:leave', () => {
      leaveRoom(userId);
      socket.emit('room:state', null);
    });

    socket.on('room:list', (ack) => {
      safeAck(ack)(listPublicRooms());
    });

    socket.on('room:settings', (patch) => {
      const r = roomOf(userId);
      if (r && patch && typeof patch === 'object') updateSettings(r, userId, patch);
    });

    socket.on('room:color', (color) => {
      const r = roomOf(userId);
      if (r) setColor(r, userId, String(color));
    });

    socket.on('room:token', (tokenId, ack) => {
      const done = safeAck(ack);
      const r = roomOf(userId);
      if (!r) return done({ ok: false, error: 'You are not at a table' });
      done(setToken(r, userId, String(tokenId ?? '')));
    });

    socket.on('room:ready', (ready) => {
      const r = roomOf(userId);
      if (r) setReady(r, userId, !!ready);
    });

    socket.on('room:addBot', () => {
      const r = roomOf(userId);
      if (!r || r.hostId !== userId) return;
      const res = addBot(r);
      if (!res.ok) socket.emit('toast', { kind: 'error', text: res.error });
      r.broadcast();
    });

    socket.on('room:kick', (seatId) => {
      const r = roomOf(userId);
      if (r) kick(r, userId, String(seatId));
    });

    socket.on('room:start', (ack) => {
      const r = roomOf(userId);
      if (!r) return safeAck(ack)({ ok: false, error: 'You are not in a room' });
      safeAck(ack)(startGame(r, userId));
    });

    socket.on('room:lobby', () => {
      const r = roomOf(userId);
      if (r) backToLobby(r, userId);
    });

    socket.on('room:chat', (text) => {
      const r = roomOf(userId);
      if (!r) return;
      const seat = r.seats.find((s) => s.id === userId);
      const clean = cleanText(text, 200);
      if (!seat || !clean) return;
      if (!getSettings().features.chatEnabled) {
        socket.emit('toast', { kind: 'error', text: 'Chat is temporarily disabled' });
        return;
      }
      const me = getUser(userId);
      if (me && me.muted_until > Date.now()) {
        socket.emit('toast', { kind: 'error', text: `You are muted until ${new Date(me.muted_until).toLocaleTimeString()}` });
        return;
      }
      if (!chatThrottle.allow(userId)) {
        socket.emit('toast', { kind: 'error', text: 'Slow down a little!' });
        return;
      }
      r.say(seat, clean);
    });

    socket.on('room:invite', (friendId) => {
      const r = roomOf(userId);
      const me = getUser(userId);
      const fid = String(friendId);
      if (!r || !me) return;
      if (!areFriends(userId, fid)) return;
      if (!inviteThrottle.allow(userId)) {
        socket.emit('toast', { kind: 'error', text: 'Too many invites — wait a minute' });
        return;
      }
      emitToUser(fid, 'invite', invitePayload(r, me));
      socket.emit('toast', { kind: 'success', text: 'Invite sent!' });
    });

    // Invite anyone by player ID (not just friends). They must be online to get the pop-up;
    // for everyone else the table link works.
    socket.on('room:invitePlayer', (rawId, ack) => {
      const done = safeAck(ack);
      const r = roomOf(userId);
      const me = getUser(userId);
      if (!r || !me) return done({ ok: false, error: 'Open a table first, then invite players to it' });
      if (r.status !== 'lobby') return done({ ok: false, error: 'The game has already started' });
      const publicId = normalizePublicId(String(rawId ?? ''));
      if (!publicId) return done({ ok: false, error: 'Player IDs have 6 letters and numbers, like #K7Q2XM' });
      const target = getUserByPublicId(publicId);
      if (!target || isBanned(target)) return done({ ok: false, error: `No player has the ID #${publicId}` });
      if (target.id === userId) return done({ ok: false, error: 'That’s your own ID — share it with others instead' });
      if (r.seats.some((s) => s.id === target.id)) return done({ ok: false, error: `${target.username} is already at your table` });
      if (r.humans().length >= r.settings.maxPlayers) return done({ ok: false, error: 'Your table is full' });
      const presence = presenceOf(target.id);
      if (presence.status === 'offline') return done({ ok: false, error: `${target.username} is offline right now — send them the invite link instead` });
      const key = `${userId}>${target.id}`;
      if (Date.now() - (recentInvites.get(key) ?? 0) < 15_000) return done({ ok: false, error: `You just invited ${target.username} — give them a moment` });
      if (!inviteThrottle.allow(userId)) return done({ ok: false, error: 'Too many invites — wait a minute' });
      recentInvites.set(key, Date.now());
      emitToUser(target.id, 'invite', invitePayload(r, me));
      done({ ok: true, data: { username: target.username, presence: presence.status } });
    });

    socket.on('game:action', (action, ack) => {
      const done = safeAck(ack);
      const r = roomOf(userId);
      if (!r?.game) return done({ ok: false, error: 'No game running' });
      if (!actionThrottle.allow(userId)) return done({ ok: false, error: 'Too many actions' });
      const parsed = ActionSchema.safeParse(action);
      if (!parsed.success) return done({ ok: false, error: 'Invalid action' });
      done(r.game.act(userId, parsed.data));
    });

    socket.on('game:emote', (emote) => {
      const r = roomOf(userId);
      const id = String(emote);
      if (!r?.game || getItem(id)?.category !== 'emote') return;
      if (!owns(userId, id) || !emoteThrottle.allow(userId)) return;
      if (!getPlayer(r.game.state, userId)) return;
      getIO().to(r.channel).emit('game:emote', { playerId: userId, emote: id });
    });

    socket.on('game:sync', () => {
      const r = roomOf(userId);
      socket.emit('room:state', r ? r.toState() : null);
      if (r?.game) socket.emit('game:update', r.game.snapshot());
    });

    socket.on('disconnect', () => {
      const last = removeSocket(userId, socket.id);
      if (last) {
        onUserOffline(userId);
        broadcastPresence(userId);
      }
    });
  });
}
