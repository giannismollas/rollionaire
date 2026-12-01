import type { CatalogItem, GemPack } from './cosmetics';
import type { Cosmetics, GameAction, GameEvent, GameSettings, GameState, Result } from './types';

export interface Equipped {
  token: string;
  dice: string;
  board: string;
  trail: string | null;
  celebration: string | null;
  title: string | null;
  frame: string | null;
}

export type Role = 'player' | 'moderator' | 'admin';

export interface UserPublic {
  id: string;
  /** Shareable player ID without the "#" (shared/ids.ts). */
  publicId: string;
  username: string;
  isGuest: boolean;
  hasEmail: boolean;
  email: string | null;
  emailVerified: boolean;
  role: Role;
  mutedUntil: number;
  level: number;
  xp: number;
  gems: number;
  avatarColor: string;
  equipped: Equipped;
  inventory: string[];
  stats: { games: number; wins: number };
  dailyReadyAt: number;
  createdAt: number;
}

export interface PublicProfile {
  id: string;
  publicId: string;
  username: string;
  level: number;
  xp: number;
  avatarColor: string;
  equipped: Equipped;
  stats: { games: number; wins: number };
  createdAt: number;
  recent: MatchSummary[];
}

export interface MatchSummary {
  id: string;
  endedAt: number;
  place: number;
  players: number;
  netWorth: number;
  gems: number;
  winnerName: string;
}

export type PresenceStatus = 'offline' | 'online' | 'lobby' | 'playing';

export interface Presence {
  status: PresenceStatus;
  roomCode?: string;
}

export interface FriendEntry {
  id: string;
  publicId: string;
  username: string;
  level: number;
  avatarColor: string;
  token: string;
  presence: Presence;
}

export interface FriendsPayload {
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  level: number;
  avatarColor: string;
  token: string;
  wins: number;
  games: number;
}

export interface RoomSettings extends GameSettings {
  name: string;
  isPrivate: boolean;
  maxPlayers: number;
}

export interface RoomSeat {
  id: string;
  name: string;
  isBot: boolean;
  color: string;
  token: string;
  dice: string;
  cosmetics: Cosmetics;
  level: number;
  ready: boolean;
  connected: boolean;
  /** Player ID of a human seat (bots have none). */
  publicId?: string;
}

export interface Announcement {
  text: string;
  level: 'info' | 'warning' | 'success';
  active: boolean;
}

export interface CatalogPayload {
  items: CatalogItem[];
  packs: GemPack[];
  featured: { day: string; items: string[]; endsAt: number; discount: number };
  prices: Record<string, number>;
  payments: { enabled: boolean; provider: 'stripe' | 'sandbox' | 'none' };
  announcement: Announcement | null;
  maintenance: { active: boolean; message: string };
  version: number;
}

export interface PaymentPublic {
  id: string;
  packId: string;
  gems: number;
  amountCents: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed' | 'refunded' | 'canceled';
  provider: string;
  createdAt: number;
}

export type ReportReason = 'cheating' | 'harassment' | 'name' | 'spam' | 'other';

export type RoomStatus = 'lobby' | 'playing' | 'ended';

export interface RoomState {
  code: string;
  hostId: string;
  settings: RoomSettings;
  seats: RoomSeat[];
  status: RoomStatus;
  chat: ChatMessage[];
}

export interface RoomSummary {
  code: string;
  name: string;
  hostName: string;
  players: number;
  maxPlayers: number;
  status: RoomStatus;
  startingCash: number;
  maxRounds: number;
}

export interface ChatMessage {
  id: string;
  userId: string | null;
  name: string;
  color: string;
  text: string;
  at: number;
  kind: 'chat' | 'system';
}

export interface GameUpdate {
  state: GameState;
  events: GameEvent[];
  serverNow: number;
  /** Only on (re)join snapshots: recent history to rebuild the activity log. */
  recent?: GameEvent[];
}

export interface MatchRewards {
  place: number;
  players: number;
  gems: number;
  xp: number;
  levelBefore: number;
  levelAfter: number;
  won: boolean;
}

export interface InvitePayload {
  from: { id: string; username: string; publicId: string };
  roomCode: string;
  roomName: string;
  players: number;
  maxPlayers: number;
}

/** What an invite link shows before you join (GET /api/rooms/:code). Knowing the code is what lets you join. */
export interface RoomPreview {
  code: string;
  name: string;
  hostName: string;
  players: number;
  maxPlayers: number;
  status: RoomStatus;
  isPrivate: boolean;
}

export interface Toast {
  kind: 'info' | 'error' | 'success';
  text: string;
}

export type Ack<T = undefined> = (r: Result<T>) => void;

export interface ServerToClientEvents {
  'room:state': (room: RoomState | null) => void;
  'room:chat': (msg: ChatMessage) => void;
  'room:kicked': (reason: string) => void;
  'game:update': (u: GameUpdate) => void;
  'game:emote': (e: { playerId: string; emote: string }) => void;
  'game:rewards': (r: MatchRewards) => void;
  invite: (inv: InvitePayload) => void;
  'friends:changed': () => void;
  presence: (p: { userId: string; presence: Presence }) => void;
  'user:update': (u: UserPublic) => void;
  toast: (t: Toast) => void;
  announcement: (a: Announcement | null) => void;
  banned: (b: { reason: string; until: number | null }) => void;
  'catalog:changed': () => void;
}

export interface ClientToServerEvents {
  'room:create': (opts: Partial<RoomSettings>, ack: Ack<{ code: string }>) => void;
  'room:join': (code: string, ack: Ack<{ code: string }>) => void;
  'room:quick': (ack: Ack<{ code: string }>) => void;
  'room:solo': (ack: Ack<{ code: string }>) => void;
  'room:leave': () => void;
  'room:list': (ack: (rooms: RoomSummary[]) => void) => void;
  'room:settings': (patch: Partial<RoomSettings>) => void;
  'room:color': (color: string) => void;
  /** Pick your miniature (token item id) in the lobby. */
  'room:token': (tokenId: string, ack: Ack) => void;
  'room:ready': (ready: boolean) => void;
  'room:addBot': () => void;
  'room:kick': (seatId: string) => void;
  'room:start': (ack: Ack) => void;
  'room:chat': (text: string) => void;
  'room:invite': (friendId: string) => void;
  /** Invite any online player to your table by their player ID. */
  'room:invitePlayer': (publicId: string, ack: Ack<{ username: string; presence: PresenceStatus }>) => void;
  'room:lobby': () => void;
  'game:action': (a: GameAction, ack: Ack) => void;
  'game:emote': (emote: string) => void;
  'game:sync': () => void;
}
