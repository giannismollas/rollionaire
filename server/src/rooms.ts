import { randomUUID } from 'node:crypto';
import { MAX_PLAYERS, PLAYER_COLORS } from '@shared/brand';
import { levelFromXp, type ItemCategory } from '@shared/cosmetics';
import { DEFAULT_SETTINGS, NO_COSMETICS, type Cosmetics, type GameState, type Result } from '@shared/types';
import { netWorth } from '@shared/rules';
import type { ChatMessage, InvitePayload, MatchRewards, RoomPreview, RoomSeat, RoomSettings, RoomState, RoomSummary } from '@shared/protocol';
import type { AdminRoom } from '@shared/admin';
import { db, transaction } from './db';
import { emitToUser, getIO, joinChannel, leaveChannel, roomChannel, setActivity, isOnline } from './hub';
import { broadcastPresence } from './social';
import { applyMatchRewards, cosmeticsOf, equipItem, equippedOf, getUser, inventoryOf, owns, toPublic, type UserRow } from './users';
import { allItems, getItem } from './catalog';
import { getSettings } from './settings';
import { logChat } from './chatlog';
import { RoomGame } from './roomGame';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = [
  'Penny Pincher',
  'Rent-a-Bot',
  'Lady Luck',
  'Mr. Mortgage',
  'Dice Dynamo',
  'Captain Cash',
  'Baron von Bot',
  'Sir Rolls-a-Lot',
  'Auntie Assets',
  'Count Coinsworth',
  'Duke of Deeds',
  'Miss Fortune',
];
const LOBBY_IDLE_MS = 3 * 60_000;
const GAME_IDLE_MS = 4 * 60_000;

const rooms = new Map<string, Room>();
const membership = new Map<string, string>(); // userId -> room code

const ok = <T>(data?: T): Result<T> => ({ ok: true, data });
const fail = (error: string): Result<never> => ({ ok: false, error });

function newCode(): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < 5; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
}

export class Room {
  hostId: string;
  settings: RoomSettings;
  seats: RoomSeat[] = [];
  status: RoomState['status'] = 'lobby';
  chat: ChatMessage[] = [];
  game: RoomGame | null = null;
  idleSince: number | null = null;
  private chatSeq = 0;

  constructor(
    readonly code: string,
    host: UserRow,
    settings: RoomSettings,
  ) {
    this.hostId = host.id;
    this.settings = settings;
  }

  get channel(): string {
    return roomChannel(this.code);
  }

  toState(): RoomState {
    return {
      code: this.code,
      hostId: this.hostId,
      settings: this.settings,
      seats: this.seats,
      status: this.status,
      chat: this.chat.slice(-60),
    };
  }

  summary(): RoomSummary {
    return {
      code: this.code,
      name: this.settings.name,
      hostName: this.seats.find((s) => s.id === this.hostId)?.name ?? '—',
      players: this.seats.length,
      maxPlayers: this.settings.maxPlayers,
      status: this.status,
      startingCash: this.settings.startingCash,
      maxRounds: this.settings.maxRounds,
    };
  }

  humans(): RoomSeat[] {
    return this.seats.filter((s) => !s.isBot);
  }

  freeColor(): string {
    const used = new Set(this.seats.map((s) => s.color));
    return PLAYER_COLORS.find((c) => !used.has(c.id))?.id ?? PLAYER_COLORS[0].id;
  }

  broadcast(): void {
    getIO().to(this.channel).emit('room:state', this.toState());
  }

  system(text: string): void {
    this.pushChat({ id: `${this.code}-${++this.chatSeq}`, userId: null, name: 'Rollionaire', color: '#C6FF3D', text, at: Date.now(), kind: 'system' });
  }

  say(seat: RoomSeat, text: string): void {
    const color = PLAYER_COLORS.find((c) => c.id === seat.color)?.hex ?? '#fff';
    this.pushChat({ id: `${this.code}-${++this.chatSeq}`, userId: seat.id, name: seat.name, color, text, at: Date.now(), kind: 'chat' });
    logChat(this.code, seat.id, seat.name, text);
  }

  /** A message from the moderation team, shown to everyone at the table. */
  staff(text: string): void {
    this.pushChat({ id: `${this.code}-${++this.chatSeq}`, userId: null, name: 'Moderator', color: '#FFC531', text, at: Date.now(), kind: 'system' });
    logChat(this.code, null, 'Moderator', text);
  }

  private pushChat(msg: ChatMessage): void {
    this.chat.push(msg);
    if (this.chat.length > 120) this.chat.splice(0, this.chat.length - 120);
    getIO().to(this.channel).emit('room:chat', msg);
  }

  /**
   * Miniatures are unique per table, like pieces from one box: humans keep theirs, bots give way.
   * A newcomer whose usual miniature is taken by another player gets another one they own.
   */
  tokenFor(user: UserRow, preferred: string): string {
    const taken = new Set(this.humans().filter((s) => s.id !== user.id).map((s) => s.token));
    if (!taken.has(preferred)) return preferred;
    return ownedTokens(user.id).find((t) => !taken.has(t)) ?? preferred;
  }

  /** Any bot sitting on `token` switches to an unused miniature. */
  bumpBots(token: string): void {
    for (const s of this.seats) if (s.isBot && s.token === token) s.token = this.unusedToken() ?? s.token;
  }

  unusedToken(): string | null {
    const used = new Set(this.seats.map((s) => s.token));
    const pool = allItems().filter((i) => i.category === 'token' && i.active && !used.has(i.id));
    return pool.length ? pool[Math.floor(Math.random() * pool.length)].id : null;
  }

  seatFromUser(user: UserRow, color?: string): RoomSeat {
    const eq = equippedOf(user);
    return {
      id: user.id,
      name: user.username,
      isBot: false,
      color: color ?? this.freeColor(),
      token: this.tokenFor(user, eq.token),
      dice: eq.dice,
      cosmetics: cosmeticsOf(user),
      level: levelFromXp(user.xp),
      ready: false,
      connected: isOnline(user.id),
      publicId: user.public_id ?? undefined,
    };
  }
}

/** Miniatures a player can use: the free ones first, then the ones they bought. */
function ownedTokens(userId: string): string[] {
  const inv = new Set(inventoryOf(userId));
  const tokens = allItems().filter((i) => i.category === 'token');
  return [...tokens.filter((i) => i.free && i.active), ...tokens.filter((i) => !i.free && inv.has(i.id))].map((i) => i.id);
}

// ---------------------------------------------------------------- queries

export function roomOf(userId: string): Room | undefined {
  const code = membership.get(userId);
  return code ? rooms.get(code) : undefined;
}

export function getRoom(code: string): Room | undefined {
  return rooms.get(code.toUpperCase());
}

/** Preview for an invite link. Players counts humans only: a bot seat is given up when someone joins. */
export function roomPreview(codeRaw: string): RoomPreview | null {
  const room = rooms.get(String(codeRaw ?? '').trim().toUpperCase());
  if (!room) return null;
  return {
    code: room.code,
    name: room.settings.name,
    hostName: room.seats.find((s) => s.id === room.hostId)?.name ?? '—',
    players: room.humans().length,
    maxPlayers: room.settings.maxPlayers,
    status: room.status,
    isPrivate: room.settings.isPrivate,
  };
}

export function invitePayload(room: Room, from: UserRow): InvitePayload {
  return {
    from: { id: from.id, username: from.username, publicId: from.public_id ?? '' },
    roomCode: room.code,
    roomName: room.settings.name,
    players: room.humans().length,
    maxPlayers: room.settings.maxPlayers,
  };
}

export function listPublicRooms(): RoomSummary[] {
  return [...rooms.values()]
    .filter((r) => !r.settings.isPrivate && r.humans().length > 0)
    .map((r) => r.summary())
    .sort((a, b) => Number(a.status !== 'lobby') - Number(b.status !== 'lobby') || b.players - a.players);
}

// ---------------------------------------------------------------- membership

function attach(room: Room, user: UserRow): void {
  membership.set(user.id, room.code);
  joinChannel(user.id, room.channel);
  setActivity(user.id, room.code, room.status === 'playing');
  broadcastPresence(user.id);
}

function sanitizeSettings(base: RoomSettings, patch: Partial<RoomSettings>, seatCount: number): RoomSettings {
  const next = { ...base };
  if (typeof patch.name === 'string') {
    const name = patch.name.replace(/\s+/g, ' ').trim().slice(0, 32);
    if (name) next.name = name;
  }
  if (typeof patch.isPrivate === 'boolean') next.isPrivate = patch.isPrivate;
  if (typeof patch.maxPlayers === 'number') next.maxPlayers = Math.max(2, Math.max(seatCount, Math.min(MAX_PLAYERS, Math.floor(patch.maxPlayers))));
  if ([1000, 1500, 2000, 2500].includes(patch.startingCash as number)) next.startingCash = patch.startingCash!;
  for (const key of ['auctions', 'doubleRentOnSet', 'evenBuild', 'chillPot', 'doubleStart', 'noRentInJail'] as const) {
    if (typeof patch[key] === 'boolean') next[key] = patch[key]!;
  }
  if (patch.timer && ['off', 'relaxed', 'normal', 'fast'].includes(patch.timer)) next.timer = patch.timer;
  if ([0, 20, 30, 50, 80].includes(patch.maxRounds as number)) next.maxRounds = patch.maxRounds!;
  return next;
}

export function createRoom(user: UserRow, opts: Partial<RoomSettings> = {}): Room {
  leaveRoom(user.id);
  const code = newCode();
  const base: RoomSettings = { ...DEFAULT_SETTINGS, name: `${user.username}'s table`, isPrivate: false, maxPlayers: MAX_PLAYERS };
  const room = new Room(code, user, sanitizeSettings(base, opts, 1));
  room.seats.push(room.seatFromUser(user));
  rooms.set(code, room);
  attach(room, user);
  room.system(`${user.username} opened the table. Invite friends with code ${code}.`);
  room.broadcast();
  return room;
}

export function joinRoom(user: UserRow, codeRaw: string): Result<{ code: string }> {
  const code = String(codeRaw ?? '').trim().toUpperCase();
  const room = rooms.get(code);
  if (!room) return fail('Room not found — check the code');
  const existing = room.seats.find((s) => s.id === user.id);
  if (existing) {
    existing.connected = true;
    attach(room, user);
    room.broadcast();
    return ok({ code });
  }
  if (room.status !== 'lobby') return fail('That game is already in progress');
  if (room.seats.length >= room.settings.maxPlayers) {
    // Replace a bot if the table is full of them
    const botIdx = room.seats.findIndex((s) => s.isBot);
    if (botIdx < 0) return fail('That table is full');
    room.seats.splice(botIdx, 1);
  }
  leaveRoom(user.id);
  const seat = room.seatFromUser(user);
  room.seats.push(seat);
  room.bumpBots(seat.token);
  attach(room, user);
  room.system(`${user.username} joined.`);
  room.broadcast();
  return ok({ code });
}

export function leaveRoom(userId: string, reason?: string): void {
  const room = roomOf(userId);
  membership.delete(userId);
  setActivity(userId, null);
  if (!room) return;
  leaveChannel(userId, room.channel);
  const seat = room.seats.find((s) => s.id === userId);
  room.seats = room.seats.filter((s) => s.id !== userId);
  if (room.game && !room.game.isOver) room.game.forfeit(userId);
  if (seat) room.system(reason ?? `${seat.name} left the table.`);
  broadcastPresence(userId);

  const humans = room.humans();
  if (humans.length === 0) {
    closeRoom(room);
    return;
  }
  if (room.hostId === userId) {
    room.hostId = humans[0].id;
    room.system(`${humans[0].name} is now the host.`);
  }
  room.broadcast();
}

function closeRoom(room: Room): void {
  if (room.game && !room.game.isOver) room.game.abort();
  for (const s of room.humans()) {
    membership.delete(s.id);
    setActivity(s.id, null);
    leaveChannel(s.id, room.channel);
  }
  rooms.delete(room.code);
}

export function quickMatch(user: UserRow): Result<{ code: string }> {
  const candidates = [...rooms.values()]
    .filter((r) => !r.settings.isPrivate && r.status === 'lobby' && r.humans().length > 0 && !r.seats.some((s) => s.id === user.id))
    .filter((r) => r.seats.length < r.settings.maxPlayers || r.seats.some((s) => s.isBot))
    .sort((a, b) => b.humans().length - a.humans().length);
  if (candidates.length) return joinRoom(user, candidates[0].code);
  const room = createRoom(user, {});
  return ok({ code: room.code });
}

/** A private table with three bots. It opens in the lobby so the player can pick a miniature, then start. */
export function soloMatch(user: UserRow): Result<{ code: string }> {
  const room = createRoom(user, { isPrivate: true, name: `${user.username} vs Bots` });
  while (room.seats.length < MAX_PLAYERS) addBot(room);
  room.broadcast();
  return ok({ code: room.code });
}

// ---------------------------------------------------------------- lobby actions (host)

export function updateSettings(room: Room, userId: string, patch: Partial<RoomSettings>): void {
  if (room.hostId !== userId || room.status !== 'lobby') return;
  room.settings = sanitizeSettings(room.settings, patch, room.seats.length);
  room.broadcast();
}

export function addBot(room: Room): Result {
  if (room.status !== 'lobby') return fail('Game already started');
  if (room.seats.length >= room.settings.maxPlayers) return fail('The table is full');
  const used = new Set(room.seats.map((s) => s.name));
  const name = BOT_NAMES.filter((n) => !used.has(n))[Math.floor(Math.random() * (BOT_NAMES.length - used.size))] ?? 'Bot';
  // Bots show off random shop items (free advertising for the shop)
  const pick = (category: ItemCategory): string | null => {
    const pool = allItems().filter((i) => i.category === category && i.active);
    return pool.length ? pool[Math.floor(Math.random() * pool.length)].id : null;
  };
  const maybe = (category: ItemCategory, chance: number) => (Math.random() < chance ? pick(category) : null);
  const cosmetics: Cosmetics = { trail: maybe('trail', 0.6), celebration: maybe('celebration', 0.7), title: maybe('title', 0.6), frame: maybe('frame', 0.5) };
  room.seats.push({
    id: `bot-${randomUUID().slice(0, 8)}`,
    name,
    isBot: true,
    color: room.freeColor(),
    token: room.unusedToken() ?? pick('token') ?? 'token_pawn',
    dice: pick('dice') ?? 'dice_classic',
    cosmetics,
    level: 1 + Math.floor(Math.random() * 30),
    ready: true,
    connected: true,
  });
  return ok();
}

export function kick(room: Room, hostId: string, seatId: string): void {
  if (room.hostId !== hostId || seatId === hostId || room.status !== 'lobby') return;
  const seat = room.seats.find((s) => s.id === seatId);
  if (!seat) return;
  if (seat.isBot) {
    room.seats = room.seats.filter((s) => s.id !== seatId);
    room.broadcast();
    return;
  }
  emitToUser(seatId, 'room:kicked', 'The host removed you from the table');
  leaveRoom(seatId, `${seat.name} was removed by the host.`);
}

export function setColor(room: Room, userId: string, color: string): void {
  if (room.status !== 'lobby') return;
  if (!PLAYER_COLORS.some((c) => c.id === color)) return;
  if (room.seats.some((s) => s.color === color && s.id !== userId)) return;
  const seat = room.seats.find((s) => s.id === userId);
  if (seat) {
    seat.color = color;
    room.broadcast();
  }
}

/** Pick your miniature in the lobby. It also becomes your default for future games. */
export function setToken(room: Room, userId: string, tokenId: string): Result {
  if (room.status !== 'lobby') return fail('The game has already started');
  const seat = room.seats.find((s) => s.id === userId);
  const item = getItem(tokenId);
  if (!seat || !item || item.category !== 'token') return fail('Unknown miniature');
  if (!owns(userId, tokenId)) return fail(`You don’t own ${item.name} yet — get it in the shop`);
  const holder = room.humans().find((s) => s.token === tokenId && s.id !== userId);
  if (holder) return fail(`${holder.name} already picked ${item.name}`);
  room.bumpBots(tokenId);
  seat.token = tokenId;
  equipItem(userId, tokenId);
  const user = getUser(userId);
  if (user) emitToUser(userId, 'user:update', toPublic(user));
  room.broadcast();
  return ok();
}

export function setReady(room: Room, userId: string, ready: boolean): void {
  const seat = room.seats.find((s) => s.id === userId);
  if (seat && room.status === 'lobby') {
    seat.ready = ready;
    room.broadcast();
  }
}

/** Refresh a member's cosmetics after they equip something. */
export function refreshSeat(userId: string): void {
  const room = roomOf(userId);
  const user = getUser(userId);
  if (!room || !user || room.status !== 'lobby') return;
  const seat = room.seats.find((s) => s.id === userId);
  if (!seat) return;
  const eq = equippedOf(user);
  // A miniature equipped in the locker only moves to the table if no other player has it here.
  const holder = room.humans().find((s) => s.id !== userId && s.token === eq.token);
  if (!holder) {
    seat.token = eq.token;
    room.bumpBots(eq.token);
  } else if (seat.token !== eq.token) {
    emitToUser(userId, 'toast', { kind: 'info', text: `${holder.name} already has that miniature at this table — you keep yours for this game` });
  }
  seat.dice = eq.dice;
  seat.cosmetics = cosmeticsOf(user);
  seat.level = levelFromXp(user.xp);
  room.broadcast();
}

export function startGame(room: Room, userId: string): Result {
  if (room.hostId !== userId) return fail('Only the host can start the game');
  if (room.status === 'playing') return fail('The game is already running');
  const features = getSettings().features;
  if (features.maintenance) return fail(features.maintenanceMessage || 'Maintenance in progress — new games are paused');
  if (room.seats.length < 2) return fail('You need at least 2 players — add a bot or invite a friend');
  const notReady = room.seats.filter((s) => !s.isBot && s.id !== room.hostId && !s.ready);
  if (notReady.length) return fail(`Waiting for ${notReady.map((s) => s.name).join(', ')} to ready up`);

  for (const seat of room.humans()) {
    const u = getUser(seat.id);
    if (u) {
      // seat.token is the miniature picked at this table (kept unique), so it is not re-read here.
      const eq = equippedOf(u);
      seat.dice = eq.dice;
      seat.cosmetics = cosmeticsOf(u);
      seat.level = levelFromXp(u.xp);
    }
  }
  const players = room.seats.map((s) => ({
    id: s.id,
    name: s.name,
    color: PLAYER_COLORS.find((c) => c.id === s.color)?.hex ?? '#ffffff',
    token: s.token,
    dice: s.dice,
    cosmetics: s.cosmetics ?? NO_COSMETICS,
    level: s.level,
    isBot: s.isBot,
  }));
  const { name: _n, isPrivate: _p, maxPlayers: _m, ...gameSettings } = room.settings;
  room.status = 'playing';
  room.game = new RoomGame(randomUUID(), players, gameSettings, {
    broadcast: (update) => getIO().to(room.channel).emit('game:update', update),
    ended: (state) => finishMatch(room, state),
  });
  for (const s of room.humans()) {
    setActivity(s.id, room.code, true);
    broadcastPresence(s.id);
  }
  room.system('The game has started. Good luck!');
  room.broadcast();
  return ok();
}

export function backToLobby(room: Room, userId: string): void {
  if (room.status !== 'ended' || room.hostId !== userId) return;
  room.status = 'lobby';
  room.game = null;
  for (const s of room.seats) s.ready = s.isBot;
  for (const s of room.humans()) setActivity(s.id, room.code, false);
  room.system('Back in the lobby — ready up for a rematch!');
  room.broadcast();
}

// ---------------------------------------------------------------- results

function finishMatch(room: Room, state: GameState): void {
  room.status = 'ended';
  const econ = getSettings().economy;
  const humans = state.players.filter((p) => !p.isBot);
  const factor = humans.length <= 1 ? econ.botGameFactor : 1;
  const eligible = state.turnNumber >= econ.minTurnsForRewards;
  const winner = state.players.find((p) => p.id === state.winnerId);
  const standings = [...state.players].sort((a, b) => (a.place ?? 99) - (b.place ?? 99));

  const rewards = new Map<string, MatchRewards>();
  try {
    transaction(() => {
      db.prepare('INSERT INTO matches (id, room_code, started_at, ended_at, winner_name, rounds, reason) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        state.id,
        room.code,
        state.startedAt,
        state.endedAt ?? Date.now(),
        winner?.name ?? null,
        state.round,
        'finished',
      );
      const ins = db.prepare(
        'INSERT INTO match_players (match_id, user_id, name, is_bot, place, net_worth, gems, xp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const p of standings) {
        const place = p.place ?? state.players.length;
        let gems = 0;
        let xp = 0;
        const user = p.isBot ? undefined : getUser(p.id);
        if (user && eligible) {
          gems = Math.round((econ.placeGems[Math.min(place - 1, econ.placeGems.length - 1)] ?? 0) * factor);
          xp = Math.round((econ.placeXp[Math.min(place - 1, econ.placeXp.length - 1)] ?? 0) * factor);
          const before = levelFromXp(user.xp);
          applyMatchRewards(user.id, gems, xp, place === 1, state.id);
          rewards.set(user.id, {
            place,
            players: state.players.length,
            gems,
            xp,
            levelBefore: before,
            levelAfter: levelFromXp(user.xp + xp),
            won: place === 1,
          });
        }
        const worth = netWorth(state, p.id);
        ins.run(state.id, p.isBot ? null : p.id, p.name, p.isBot ? 1 : 0, place, worth, gems, xp);
      }
    });
  } catch (e) {
    console.error('Failed to record match', e);
  }
  for (const h of humans) {
    const r = rewards.get(h.id) ?? {
      place: h.place ?? state.players.length,
      players: state.players.length,
      gems: 0,
      xp: 0,
      levelBefore: h.level,
      levelAfter: h.level,
      won: h.place === 1,
    };
    emitToUser(h.id, 'game:rewards', r);
    const u = getUser(h.id);
    if (u) emitToUser(h.id, 'user:update', toPublic(u));
    if (membership.get(h.id) === room.code) {
      setActivity(h.id, room.code, false);
      broadcastPresence(h.id);
    }
  }
  if (!eligible) room.system('That game was too short to award gems.');
  room.broadcast();
}

// ---------------------------------------------------------------- connection lifecycle

export function onUserOnline(user: UserRow): Room | undefined {
  const room = roomOf(user.id);
  if (!room) return undefined;
  joinChannel(user.id, room.channel);
  const seat = room.seats.find((s) => s.id === user.id);
  if (seat && !seat.connected) {
    seat.connected = true;
    room.game?.setConnected(user.id, true);
    room.system(`${seat.name} reconnected.`);
    room.broadcast();
  }
  return room;
}

export function onUserOffline(userId: string): void {
  const room = roomOf(userId);
  if (!room) return;
  const seat = room.seats.find((s) => s.id === userId);
  if (!seat) return;
  seat.connected = false;
  room.game?.setConnected(userId, false);
  room.system(`${seat.name} disconnected.`);
  room.broadcast();
}

// ---------------------------------------------------------------- global loop

let lastSweep = 0;
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.game && room.status === 'playing') {
      try {
        room.game.tick(now);
      } catch (e) {
        console.error(`Game tick failed in room ${room.code}`, e);
      }
    }
  }
  if (now - lastSweep < 5000) return;
  lastSweep = now;
  for (const room of [...rooms.values()]) {
    const connected = room.humans().filter((s) => s.connected);
    if (connected.length > 0) {
      room.idleSince = null;
      continue;
    }
    room.idleSince ??= now;
    const limit = room.status === 'playing' ? GAME_IDLE_MS : LOBBY_IDLE_MS;
    if (now - room.idleSince > limit) closeRoom(room);
  }
}, 200).unref?.();

export function roomCount(): number {
  return rooms.size;
}

// ---------------------------------------------------------------- admin

export function adminRooms(): AdminRoom[] {
  return [...rooms.values()].map((r) => {
    const s = r.game?.state ?? null;
    return {
      code: r.code,
      name: r.settings.name,
      status: r.status,
      isPrivate: r.settings.isPrivate,
      hostName: r.seats.find((x) => x.id === r.hostId)?.name ?? '—',
      seats: r.seats.map((seat) => {
        const p = s?.players.find((x) => x.id === seat.id);
        return { id: seat.id, name: seat.name, isBot: seat.isBot, connected: seat.connected, cash: p ? p.cash : null, bankrupt: !!p?.bankrupt };
      }),
      round: s ? s.round : null,
      turn: s ? s.turnNumber : null,
      phase: s ? s.phase : null,
      idleSince: r.idleSince,
      chat: r.chat.slice(-40).map((m) => ({ name: m.name, text: m.text, at: m.at, kind: m.kind })),
    };
  });
}

export function liveGameCount(): number {
  return [...rooms.values()].filter((r) => r.status === 'playing').length;
}

export function adminCloseRoom(code: string, reason: string): boolean {
  const room = getRoom(code);
  if (!room) return false;
  const humans = room.humans();
  for (const s of humans) emitToUser(s.id, 'room:kicked', reason || 'This table was closed by a moderator');
  closeRoom(room);
  for (const s of humans) {
    emitToUser(s.id, 'room:state', null);
    broadcastPresence(s.id);
  }
  return true;
}

export function adminKick(code: string, userId: string, reason: string): boolean {
  const room = getRoom(code);
  if (!room || !room.seats.some((s) => s.id === userId)) return false;
  const seat = room.seats.find((s) => s.id === userId)!;
  if (seat.isBot) {
    if (room.status !== 'lobby') return false;
    room.seats = room.seats.filter((s) => s.id !== userId);
    room.broadcast();
    return true;
  }
  emitToUser(userId, 'room:kicked', reason || 'You were removed from the table by a moderator');
  leaveRoom(userId, `${seat.name} was removed by a moderator.`);
  return true;
}

export function adminRoomMessage(code: string, text: string): boolean {
  const room = getRoom(code);
  if (!room) return false;
  room.staff(text);
  return true;
}
