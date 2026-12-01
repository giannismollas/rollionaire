import type { Server } from 'socket.io';
import type { ClientToServerEvents, Presence, ServerToClientEvents } from '@shared/protocol';

export interface SocketData {
  userId: string;
}

export type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

let io: IO | null = null;
const userSockets = new Map<string, Set<string>>();
const userActivity = new Map<string, { code: string; playing: boolean }>();

export function setIO(server: IO): void {
  io = server;
}

export function getIO(): IO {
  if (!io) throw new Error('Socket server not ready');
  return io;
}

export function roomChannel(code: string): string {
  return `room:${code}`;
}

/** Returns true if this is the user's first live socket. */
export function addSocket(userId: string, socketId: string): boolean {
  let set = userSockets.get(userId);
  if (!set) userSockets.set(userId, (set = new Set()));
  set.add(socketId);
  return set.size === 1;
}

/** Returns true if the user has no live sockets left. */
export function removeSocket(userId: string, socketId: string): boolean {
  const set = userSockets.get(userId);
  if (!set) return true;
  set.delete(socketId);
  if (set.size === 0) {
    userSockets.delete(userId);
    return true;
  }
  return false;
}

export function isOnline(userId: string): boolean {
  return (userSockets.get(userId)?.size ?? 0) > 0;
}

export function socketIdsOf(userId: string): string[] {
  return [...(userSockets.get(userId) ?? [])];
}

export function emitToUser<E extends keyof ServerToClientEvents>(userId: string, event: E, ...args: Parameters<ServerToClientEvents[E]>): void {
  const ids = socketIdsOf(userId);
  if (!io || ids.length === 0) return;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (io.to(ids) as any).emit(event, ...args);
}

export function joinChannel(userId: string, channel: string): void {
  if (!io) return;
  for (const id of socketIdsOf(userId)) io.sockets.sockets.get(id)?.join(channel);
}

export function leaveChannel(userId: string, channel: string): void {
  if (!io) return;
  for (const id of socketIdsOf(userId)) io.sockets.sockets.get(id)?.leave(channel);
}

export function setActivity(userId: string, code: string | null, playing = false): void {
  if (code) userActivity.set(userId, { code, playing });
  else userActivity.delete(userId);
}

export function presenceOf(userId: string): Presence {
  if (!isOnline(userId)) return { status: 'offline' };
  const a = userActivity.get(userId);
  if (!a) return { status: 'online' };
  return { status: a.playing ? 'playing' : 'lobby', roomCode: a.code };
}

export function onlineCount(): number {
  return userSockets.size;
}
