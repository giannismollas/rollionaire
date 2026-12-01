import type { PresenceStatus, RoomSettings, RoomSummary } from '@shared/protocol';
import type { GameAction } from '@shared/types';
import { toast } from '../store/ui';
import { sfx } from './audio';
import { emit, emitAck, getSocket } from './socket';

export async function act(action: GameAction): Promise<boolean> {
  const r = await emitAck('game:action', action);
  if (!r.ok) {
    sfx('error');
    toast('error', r.error);
  }
  return r.ok;
}

async function roomCall(event: 'room:quick' | 'room:solo'): Promise<boolean> {
  const r = await emitAck<{ code: string }>(event);
  if (!r.ok) toast('error', r.error);
  return r.ok;
}

export const quickPlay = () => roomCall('room:quick');
export const playBots = () => roomCall('room:solo');

export async function createRoom(opts: Partial<RoomSettings>): Promise<boolean> {
  const r = await emitAck<{ code: string }>('room:create', opts);
  if (!r.ok) toast('error', r.error);
  return r.ok;
}

export async function joinRoom(code: string): Promise<boolean> {
  const r = await emitAck<{ code: string }>('room:join', code.trim().toUpperCase());
  if (!r.ok) toast('error', r.error);
  return r.ok;
}

export function leaveRoom(): void {
  emit('room:leave');
}

export async function startGame(): Promise<void> {
  const r = await emitAck('room:start');
  if (!r.ok) {
    sfx('error');
    toast('error', r.error);
  }
}

export function listRooms(): Promise<RoomSummary[]> {
  return new Promise((resolve) => {
    const s = getSocket();
    if (!s?.connected) return resolve([]);
    s.timeout(6000).emit('room:list', (err: unknown, rooms: RoomSummary[]) => resolve(err ? [] : rooms));
  });
}

/** Pick your miniature at the table (unique per table; also becomes your default). */
export async function roomToken(tokenId: string): Promise<boolean> {
  const r = await emitAck('room:token', tokenId);
  if (!r.ok) {
    sfx('error');
    toast('error', r.error);
  } else sfx('pop');
  return r.ok;
}

export const roomSettings = (patch: Partial<RoomSettings>) => emit('room:settings', patch);
export const roomColor = (color: string) => emit('room:color', color);
export const roomReady = (ready: boolean) => emit('room:ready', ready);
export const roomAddBot = () => emit('room:addBot');
export const roomKick = (id: string) => emit('room:kick', id);
export const roomChat = (text: string) => emit('room:chat', text);
export const roomInvite = (friendId: string) => emit('room:invite', friendId);

/** Invite any online player to your table by player ID. Resolves to an error message, or null when sent. */
export async function invitePlayer(publicId: string): Promise<string | null> {
  const r = await emitAck<{ username: string; presence: PresenceStatus }>('room:invitePlayer', publicId);
  if (!r.ok) {
    sfx('error');
    return r.error;
  }
  sfx('pop');
  const who = r.data!.username;
  toast('success', r.data!.presence === 'playing' ? `Invite sent to ${who} — they’re finishing a game right now` : `Invite sent to ${who}`);
  return null;
}

/** "https://host/r/ABCDE", "r/abcde" or "abcde" → "ABCDE"; null if it isn't a table code or link. */
export function tableCodeFrom(input: string): string | null {
  const s = input.trim();
  const fromLink = /\/r\/([A-Za-z0-9]{4,8})(?:[/?#]|$)/.exec(s)?.[1];
  const code = (fromLink ?? s).toUpperCase();
  return /^[A-Z0-9]{5}$/.test(code) ? code : null;
}
export const roomBackToLobby = () => emit('room:lobby');
export const sendEmote = (id: string) => emit('game:emote', id);
