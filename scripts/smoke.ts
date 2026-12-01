/**
 * End-to-end smoke test against a running server (npm run dev → http://localhost:3001,
 * npm start → http://localhost:3000):
 *   npx tsx scripts/smoke.ts [baseUrl] [seconds]
 * Creates a guest, starts a solo game vs 3 bots and plays the human seat automatically.
 */
import { io } from 'socket.io-client';
import type { GameUpdate } from '../shared/protocol';
import { actorId } from '../shared/rules';

const base = process.argv[2] ?? 'http://localhost:3001';
const seconds = Number(process.argv[3] ?? 25);

const res = await fetch(`${base}/api/auth/guest`, { method: 'POST' });
const { token, user } = (await res.json()) as { token: string; user: { id: string; username: string; gems: number } };
console.log(`guest: ${user.username} (${user.gems} gems)`);

const socket = io(base, { auth: { token }, transports: ['websocket'] });
let updates = 0;
let events = 0;
let lastPhase = '';
let acting = false;

socket.on('connect', () => {
  socket.emit('room:solo', (r: unknown) => console.log('room:solo ->', JSON.stringify(r)));
});
socket.on('connect_error', (e) => console.error('connect_error', e.message));
socket.on('room:state', (room) => room && console.log(`room ${room.code} status=${room.status} seats=${room.seats.length}`));
socket.on('game:rewards', (r) => console.log('rewards', r));

let latest: GameUpdate | null = null;

socket.on('game:update', (u: GameUpdate) => {
  updates++;
  events += u.events.length;
  latest = u;
  const s = u.state;
  const key = `${s.phase}:${s.turnNumber}`;
  if (key !== lastPhase && s.phase === 'preRoll') {
    const cur = s.players[s.turnIndex];
    console.log(`turn ${String(s.turnNumber).padStart(3)} r${s.round} ${cur.name.padEnd(16)} cash=${s.players.map((p) => p.cash).join('/')}`);
  }
  lastPhase = key;
  decide(u);
});

function decide(u: GameUpdate) {
  if (acting) return;
  const s = u.state;
  const me = user.id;
  const send = (a: object) => {
    acting = true;
    const wait = Math.max(0, s.busyUntil - u.serverNow) + 150;
    setTimeout(() => socket.emit('game:action', a, (r: { ok: boolean; error?: string }) => {
      acting = false;
      if (!r.ok) console.log('action failed', JSON.stringify(a), r.error);
      if (latest && latest !== u) decide(latest);
    }), wait);
  };
  if (s.phase === 'auction' && s.auction && s.auction.participants.includes(me) && !s.auction.passed.includes(me) && s.auction.bidderId !== me) {
    return send({ type: 'passAuction' });
  }
  if (actorId(s) !== me) return;
  if (s.phase === 'preRoll') send({ type: 'roll' });
  else if (s.phase === 'buyDecision') send({ type: s.players.find((p) => p.id === me)!.cash > 300 ? 'buy' : 'decline' });
  else if (s.phase === 'postRoll') send({ type: s.rollAgain ? 'roll' : 'endTurn' });
  else if (s.phase === 'debt') send({ type: 'bankrupt' });
}

setTimeout(() => {
  console.log(`\nreceived ${updates} updates / ${events} events in ${seconds}s`);
  socket.close();
  process.exit(updates > 3 ? 0 : 1);
}, seconds * 1000);
