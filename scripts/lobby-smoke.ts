/**
 * End-to-end test for picking miniatures in the lobby (and the Play vs Bots lobby).
 *   npx tsx scripts/lobby-smoke.ts [baseUrl]      (default http://localhost:3001, e.g. `npm run dev`)
 * Uses throwaway guests only.
 */
import { io, type Socket } from 'socket.io-client';

const base = process.argv[2] ?? 'http://localhost:3001';

let failures = 0;
function check(name: string, cond: unknown, extra?: unknown): void {
  if (cond) console.log(`  ✔ ${name}`);
  else {
    failures++;
    console.log(`  ✖ ${name}`, extra ?? '');
  }
}

type Guest = { token: string; user: { id: string; username: string; inventory: string[]; equipped: { token: string } } };
type Seat = { id: string; isBot: boolean; token: string; ready: boolean };
type Room = { code: string; status: string; hostId: string; seats: Seat[] };
type Ack<T = unknown> = { ok: boolean; error?: string; data?: T };

const guest = async () => (await (await fetch(`${base}/api/auth/guest`, { method: 'POST' })).json()) as Guest;
const catalog = (await (await fetch(`${base}/api/catalog`)).json()) as { items: { id: string; category: string; free?: boolean; active: boolean }[] };
const tokens = catalog.items.filter((i) => i.category === 'token' && i.active);
const freeTokens = tokens.filter((i) => i.free).map((i) => i.id);
const premium = tokens.find((i) => !i.free)!.id;

/** A socket that remembers the latest room state it was sent. */
async function player(g: Guest) {
  const s: Socket = io(base, { auth: { token: g.token }, transports: ['websocket'] });
  let room: Room | null = null;
  s.on('room:state', (r: Room | null) => (room = r));
  await new Promise<void>((resolve, reject) => {
    s.once('connect', () => resolve());
    s.once('connect_error', reject);
  });
  const ask = <T = unknown>(event: string, ...args: unknown[]) =>
    new Promise<Ack<T>>((resolve) => s.timeout(5000).emit(event, ...args, (err: unknown, r: Ack<T>) => resolve(err ? { ok: false, error: 'timeout' } : r)));
  const settle = () => new Promise((r) => setTimeout(r, 250));
  return { s, ask, settle, room: () => room!, me: () => room!.seats.find((x) => x.id === g.user.id)! };
}

const uniqueTokens = (r: Room) => new Set(r.seats.map((s) => s.token)).size === r.seats.length;

console.log(`Catalog: ${tokens.length} miniatures, ${freeTokens.length} free (${freeTokens.join(', ')})`);
const A = await guest();
const B = await guest();
const a = await player(A);
const b = await player(B);

console.log('Play vs Bots opens a lobby');
const solo = await a.ask<{ code: string }>('room:solo');
await a.settle();
check('solo table is created', solo.ok, solo);
check('…and waits in the lobby with 3 bots', a.room()?.status === 'lobby' && a.room().seats.filter((s) => s.isBot).length === 3, a.room());
check('every seat has a different miniature', uniqueTokens(a.room()), a.room().seats.map((s) => s.token));

console.log('Picking a miniature');
const notOwned = await a.ask('room:token', premium);
check('a miniature you don’t own is refused', !notOwned.ok && /don’t own/.test(notOwned.error ?? ''), notOwned);
const pick = freeTokens.find((t) => t !== a.me().token) ?? freeTokens[0];
const botHolder = a.room().seats.find((s) => s.isBot);
const picked = await a.ask('room:token', pick);
await a.settle();
check(`picking a free miniature works (${pick})`, picked.ok && a.me().token === pick, picked);
check('miniatures stay unique after the pick', uniqueTokens(a.room()), a.room().seats.map((s) => s.token));
const me = (await (await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${A.token}` } })).json()) as { user: Guest['user'] };
check('the pick becomes your default miniature', me.user.equipped.token === pick, me.user.equipped);
if (botHolder) {
  // Force a clash: give the bot's miniature to the player by picking it if it is free.
  const botToken = a.room().seats.find((s) => s.isBot && freeTokens.includes(s.token))?.token;
  if (botToken) {
    const steal = await a.ask('room:token', botToken);
    await a.settle();
    check('a bot gives up a miniature a player picks', steal.ok && a.me().token === botToken && uniqueTokens(a.room()), a.room().seats);
  }
}
const started = await a.ask('room:start');
await a.settle();
check('the host can start the bot game from the lobby', started.ok && a.room().status === 'playing', started);
a.s.emit('room:leave');
await a.settle();

console.log('Two players, one box of miniatures');
await a.ask('room:token', 'token_pawn'); // not at a table any more → refused, harmless
const created = await a.ask<{ code: string }>('room:create', { isPrivate: true, name: 'Miniature test' });
await a.settle();
const hostPick = await a.ask('room:token', 'token_pawn');
await a.settle();
check('host picks the Classic Pawn', hostPick.ok && a.me().token === 'token_pawn', hostPick);
const joined = await b.ask('room:join', created.data!.code);
await b.settle();
const bToken = b.me()?.token;
check('a newcomer whose usual miniature is taken gets another one', joined.ok && (freeTokens.length < 2 ? true : bToken !== 'token_pawn'), { bToken, freeTokens });
const clash = await b.ask('room:token', 'token_pawn');
check('you can’t pick a miniature another player has', !clash.ok && /already picked/.test(clash.error ?? ''), clash);
a.s.emit('room:addBot');
await a.settle();
check('bots added later get unused miniatures', uniqueTokens(a.room()), a.room().seats.map((s) => s.token));
b.s.emit('room:ready', true);
await b.settle();
const go = await a.ask('room:start');
await a.settle();
check('the game starts with everyone’s picked miniature', go.ok && a.room().status === 'playing', go);

a.s.emit('room:leave');
b.s.emit('room:leave');
a.s.disconnect();
b.s.disconnect();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
