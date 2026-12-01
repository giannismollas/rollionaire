/**
 * End-to-end test for player IDs, invites by ID, invite-link previews and adding friends by ID.
 *   npx tsx scripts/invite-smoke.ts [baseUrl]      (default http://localhost:3001, e.g. `npm run dev`)
 * Creates three throwaway guests; no admin credentials needed.
 */
import { io, type Socket } from 'socket.io-client';

const base = process.argv[2] ?? 'http://localhost:3001';
const ID_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;

let failures = 0;
function check(name: string, cond: unknown, extra?: unknown): void {
  if (cond) console.log(`  ✔ ${name}`);
  else {
    failures++;
    console.log(`  ✖ ${name}`, extra ?? '');
  }
}

async function call<T = Record<string, unknown>>(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
}

type Guest = { token: string; user: { id: string; publicId: string; username: string } };
type Ack<T = unknown> = { ok: boolean; error?: string; data?: T };

const connect = (token: string) =>
  new Promise<Socket>((resolve, reject) => {
    const s = io(base, { auth: { token }, transports: ['websocket'] });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
const ask = <T = unknown>(s: Socket, event: string, ...args: unknown[]) => new Promise<Ack<T>>((resolve) => s.timeout(5000).emit(event, ...args, (err: unknown, r: Ack<T>) => resolve(err ? { ok: false, error: 'timeout' } : r)));
const next = <T>(s: Socket, event: string, ms = 3000) =>
  new Promise<T | null>((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    s.once(event, (v: T) => {
      clearTimeout(t);
      resolve(v);
    });
  });

console.log('Player IDs');
const [A, B, C] = await Promise.all([1, 2, 3].map(async () => (await call<Guest>('POST', '/auth/guest')).data));
check('every guest gets a player ID', [A, B, C].every((g) => ID_RE.test(g.user.publicId)), [A, B, C].map((g) => g.user.publicId));
check('player IDs are unique', new Set([A, B, C].map((g) => g.user.publicId)).size === 3);
const me = await call<{ user: { publicId: string } }>('GET', '/me', A.token);
check('/me returns the same ID', me.data.user.publicId === A.user.publicId);

console.log('Invite by ID');
const sa = await connect(A.token);
const sb = await connect(B.token);
const notInRoom = await ask(sa, 'room:invitePlayer', B.user.publicId);
check('must be at a table to invite', !notInRoom.ok && /table/i.test(notInRoom.error ?? ''), notInRoom);
const stateP = next<{ seats: { id: string; publicId?: string }[] }>(sa, 'room:state');
const created = await ask<{ code: string }>(sa, 'room:create', { isPrivate: true, name: 'Invite test' });
check('host creates a private table', created.ok && !!created.data?.code, created);
const code = created.data!.code;
const state = await stateP;
check('seats carry player IDs', state?.seats.find((s) => s.id === A.user.id)?.publicId === A.user.publicId, state?.seats);

const bad = await ask(sa, 'room:invitePlayer', 'HELLO');
check('malformed ID is rejected', !bad.ok && /6 letters/.test(bad.error ?? ''), bad);
const unknown = await ask(sa, 'room:invitePlayer', '#ZZZZZZ');
check('unknown ID is rejected', !unknown.ok && /No player/.test(unknown.error ?? ''), unknown);
const self = await ask(sa, 'room:invitePlayer', A.user.publicId);
check('cannot invite yourself', !self.ok && /own ID/.test(self.error ?? ''), self);
const offline = await ask(sa, 'room:invitePlayer', C.user.publicId);
check('offline player → suggests the link', !offline.ok && /offline/.test(offline.error ?? ''), offline);

const inviteP = next<{ roomCode: string; from: { publicId: string }; players: number; maxPlayers: number }>(sb, 'invite');
const messy = `#${B.user.publicId.slice(0, 3).toLowerCase()}-${B.user.publicId.slice(3).toLowerCase()}`;
const sent = await ask<{ username: string }>(sa, 'room:invitePlayer', messy);
check(`invite by ID works with "${messy}" (case, # and dash ignored)`, sent.ok && sent.data?.username === B.user.username, sent);
const inv = await inviteP;
check('invitee gets the pop-up with table code and inviter ID', inv?.roomCode === code && inv.from.publicId === A.user.publicId && inv.players === 1, inv);
const again = await ask(sa, 'room:invitePlayer', B.user.publicId);
check('repeat invite is throttled', !again.ok && /just invited/.test(again.error ?? ''), again);

const joined = await ask(sb, 'room:join', code);
check('invitee joins with the code from the invite', joined.ok, joined);
const seated = await ask(sa, 'room:invitePlayer', B.user.publicId);
check('cannot invite someone already seated', !seated.ok && /already at your table/.test(seated.error ?? ''), seated);

console.log('Invite links');
const preview = await call<{ room: { code: string; hostName: string; players: number; status: string; isPrivate: boolean } }>('GET', `/rooms/${code.toLowerCase()}`);
check('link preview shows host, players and status', preview.data.room?.hostName === A.user.username && preview.data.room.players === 2 && preview.data.room.status === 'lobby', preview.data);
const gone = await call('GET', '/rooms/QQQQQ');
check('closed table link → 404', gone.status === 404, gone.status);

console.log('Friends by ID');
const req = await call<{ message: string }>('POST', '/friends/request', B.token, { query: `#${A.user.publicId}` });
check('add friend by #ID', req.status === 200 && /request sent/i.test(req.data.message), req.data);
const incoming = await call<{ incoming: { id: string; publicId: string }[] }>('GET', '/friends', A.token);
check('request arrives with the sender’s ID', incoming.data.incoming.some((f) => f.id === B.user.id && f.publicId === B.user.publicId), incoming.data);
const noOne = await call<{ error: string }>('POST', '/friends/request', B.token, { query: '#ZZZZZZ' });
check('unknown ID → error', noOne.status === 400, noOne);
const byName = await call('POST', '/friends/request', C.token, { query: A.user.username });
check('adding by username still works', byName.status === 200, byName.data);

sa.emit('room:leave');
sb.emit('room:leave');
sa.disconnect();
sb.disconnect();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
