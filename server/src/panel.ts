/**
 * Admin panel access.
 *
 * The panel is opened with an access code. The code itself is never stored or shipped anywhere:
 * the database (or the ADMIN_CODE_HASH env var) only holds a salted scrypt hash, and the browser only
 * ever gets a random session token in an HttpOnly cookie. Panel sessions are separate from game
 * sessions, so a player's game login can never reach the admin API.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Router, json, type NextFunction, type Request, type Response } from 'express';
import { db } from './db';
import { createUser, getUser, type UserRow } from './users';
import { ipOf } from './http';
import { auditLog } from './moderation';

export const PANEL_COOKIE = 'rl_panel';
const SESSION_MS = 12 * 60 * 60 * 1000; // a session lasts at most 12 hours…
const IDLE_MS = 3 * 60 * 60 * 1000; // …and ends after 3 idle hours
const MIN_CODE_LENGTH = 12;
const OWNER_NAME = 'Panel owner'; // has a space, so no player can ever register it

// ---------------------------------------------------------------- the code

const SCRYPT = { N: 1 << 15, r: 8, p: 1, keylen: 64 };
const maxmem = (N: number, r: number) => 256 * N * r; // scrypt needs 128·N·r bytes; leave headroom

export function hashAccessCode(code: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(code, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: maxmem(SCRYPT.N, SCRYPT.r) });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyAccessCode(code: string, stored: string): boolean {
  const [algo, n, r, p, saltB64, hashB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !hashB64) return false;
  const N = Number(n);
  const R = Number(r);
  const P = Number(p);
  if (!N || !R || !P) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = scryptSync(code, Buffer.from(saltB64, 'base64'), expected.length, { N, r: R, p: P, maxmem: maxmem(N, R) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

interface AccessRow {
  code_hash: string;
  owner_id: string | null;
  updated_at: number;
}
const accessRow = () => db.prepare('SELECT code_hash, owner_id, updated_at FROM panel_access WHERE id = 1').get() as AccessRow | undefined;

/** The stored hash; ADMIN_CODE_HASH (from `npm run admin -- hash-code`) overrides the database. */
function storedHash(): string | null {
  return process.env.ADMIN_CODE_HASH?.trim() || accessRow()?.code_hash || null;
}

export const accessConfigured = (): boolean => !!storedHash();

export function codeProblem(code: string): string | null {
  if (code.length < MIN_CODE_LENGTH) return `Use at least ${MIN_CODE_LENGTH} characters`;
  if (code.length > 200) return 'That code is too long';
  return null;
}

/** Set or change the access code. Every open panel session is signed out. */
export function setAccessCode(code: string): void {
  const hash = hashAccessCode(code);
  db.prepare(
    `INSERT INTO panel_access (id, code_hash, owner_id, updated_at) VALUES (1, ?, NULL, ?)
     ON CONFLICT(id) DO UPDATE SET code_hash = excluded.code_hash, updated_at = excluded.updated_at`,
  ).run(hash, Date.now());
  db.prepare('DELETE FROM panel_sessions').run();
}

// ---------------------------------------------------------------- the owner account

/** Admin actions are attributed to one account that can't play or sign in with a password. */
export function ownerUser(): UserRow {
  const row = accessRow();
  const existing = row?.owner_id ? getUser(row.owner_id) : undefined;
  if (existing) return existing;
  const byName = db.prepare('SELECT * FROM users WHERE username = ?').get(OWNER_NAME) as UserRow | undefined;
  const owner = byName ?? createUser({ username: OWNER_NAME, passHash: null, isGuest: false, role: 'admin', gems: 0 });
  if (row) db.prepare('UPDATE panel_access SET owner_id = ? WHERE id = 1').run(owner.id);
  return owner;
}

export function isOwner(userId: string): boolean {
  return accessRow()?.owner_id === userId;
}

// ---------------------------------------------------------------- sessions

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function openSession(ip: string | null, agent: string | undefined): string {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('DELETE FROM panel_sessions WHERE expires_at < ? OR last_seen < ?').run(now, now - IDLE_MS);
  db.prepare('INSERT INTO panel_sessions (token_hash, created_at, expires_at, last_seen, ip, agent) VALUES (?, ?, ?, ?, ?, ?)').run(
    sha256(token),
    now,
    now + SESSION_MS,
    now,
    ip,
    (agent ?? '').slice(0, 200),
  );
  return token;
}

export function closeSession(token: string | null): void {
  if (token) db.prepare('DELETE FROM panel_sessions WHERE token_hash = ?').run(sha256(token));
}

export function closeOtherSessions(token: string | null): number {
  const r = db.prepare('DELETE FROM panel_sessions WHERE token_hash != ?').run(sha256(token ?? ''));
  return Number(r.changes);
}

export function sessionCount(): number {
  const now = Date.now();
  return (db.prepare('SELECT COUNT(*) AS n FROM panel_sessions WHERE expires_at > ? AND last_seen > ?').get(now, now - IDLE_MS) as { n: number }).n;
}

function validSession(token: string | null): boolean {
  if (!token || token.length > 100) return false;
  const now = Date.now();
  const row = db.prepare('SELECT last_seen FROM panel_sessions WHERE token_hash = ? AND expires_at > ?').get(sha256(token), now) as { last_seen: number } | undefined;
  if (!row || row.last_seen < now - IDLE_MS) return false;
  if (now - row.last_seen > 60_000) db.prepare('UPDATE panel_sessions SET last_seen = ? WHERE token_hash = ?').run(now, sha256(token));
  return true;
}

// ---------------------------------------------------------------- HTTP helpers

export function panelToken(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === PANEL_COOKIE) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export const hasPanelSession = (req: Request): boolean => validSession(panelToken(req));

export function setPanelCookie(req: Request, res: Response, token: string | null): void {
  const parts = [`${PANEL_COOKIE}=${token ? encodeURIComponent(token) : ''}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${token ? SESSION_MS / 1000 : 0}`];
  if (req.secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

/**
 * Guard for the admin API: a live panel session plus the X-Panel header. Browsers can't add that
 * header to cross-site requests without CORS (which this server never grants), so it blocks CSRF.
 */
export function requirePanel(req: Request, res: Response, next: NextFunction): void {
  if (req.get('x-panel') !== '1' || !hasPanelSession(req)) {
    res.status(401).json({ error: 'The panel is locked' });
    return;
  }
  res.locals.admin = ownerUser();
  next();
}

// ---------------------------------------------------------------- brute-force protection

const failures = new Map<string, number[]>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

/** Minutes until this IP may try again, or 0. */
export function lockedOut(ip: string): number {
  const now = Date.now();
  const list = (failures.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  failures.set(ip, list);
  return list.length >= MAX_FAILURES ? Math.ceil((list[0] + WINDOW_MS - now) / 60_000) : 0;
}

export function recordFailure(ip: string): void {
  failures.set(ip, [...(failures.get(ip) ?? []), Date.now()]);
}

export function clearFailures(ip: string): void {
  failures.delete(ip);
}

export function checkCode(code: string): boolean {
  const stored = storedHash();
  return !!stored && verifyAccessCode(code, stored);
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, list] of failures) if (!list.some((t) => now - t < WINDOW_MS)) failures.delete(ip);
}, WINDOW_MS).unref?.();

// ---------------------------------------------------------------- routes

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** /api/panel: unlock with the code, lock again. Everything else lives behind requirePanel. */
export function createPanelApi(): Router {
  const r = Router();
  r.use(json({ limit: '4kb' }));

  r.post('/unlock', async (req, res) => {
    const ip = ipOf(req) ?? 'unknown';
    const wait = lockedOut(ip);
    if (wait) {
      res.status(429).json({ error: `Too many attempts. Try again in ${wait} minute${wait === 1 ? '' : 's'}.` });
      return;
    }
    if (!accessConfigured()) {
      res.status(503).json({ error: 'No access code is set. On the server run: npm run admin -- set-code' });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    await pause(300 + Math.random() * 300); // flattens timing and slows guessing
    if (!code || !checkCode(code)) {
      recordFailure(ip);
      auditLog(null, 'panel.unlockFailed', null, null, null, ip);
      res.status(401).json({ error: 'That code isn’t right' });
      return;
    }
    clearFailures(ip);
    setPanelCookie(req, res, openSession(ip, req.get('user-agent')));
    auditLog(ownerUser().id, 'panel.unlock', null, null, null, ip);
    res.json({ ok: true });
  });

  r.post('/lock', (req, res) => {
    if (req.get('x-panel') !== '1') {
      res.status(400).json({ error: 'Bad request' });
      return;
    }
    closeSession(panelToken(req));
    setPanelCookie(req, res, null);
    res.json({ ok: true });
  });

  return r;
}

/**
 * The only page anyone sees at /admin without a session: one input, no app code, no assets.
 * Inline script and styles are allowed by a per-response nonce, nothing else loads.
 */
export function sendGate(res: Response): void {
  const nonce = randomBytes(16).toString('base64');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  );
  res.type('html').send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Locked</title>
<style nonce="${nonce}">
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px;
    background: radial-gradient(800px 500px at 70% 0%, rgba(139,92,255,.18), transparent 60%), #0b0a16;
    color: #f6f4ff; font: 15px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; }
  form { width: min(360px, 100%); display: flex; flex-direction: column; gap: 14px; padding: 26px;
    border-radius: 20px; background: rgba(20,17,40,.92); border: 1px solid rgba(255,255,255,.12);
    box-shadow: 0 28px 70px -16px rgba(4,2,18,.72); }
  h1 { margin: 0; font-size: 20px; letter-spacing: -.01em; }
  label { font-size: 12.5px; font-weight: 600; color: #c3bde3; }
  input { width: 100%; height: 46px; padding: 0 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,.14);
    background: rgba(5,4,14,.5); color: #f6f4ff; font: inherit; font-size: 16px; outline: none; }
  input:focus { border-color: rgba(198,255,61,.7); box-shadow: 0 0 0 4px rgba(198,255,61,.14); }
  button { height: 46px; border: 0; border-radius: 12px; background: linear-gradient(180deg,#d6ff66,#b6f22a);
    color: #172200; font: inherit; font-weight: 700; cursor: pointer; }
  button:disabled { opacity: .5; cursor: wait; }
  p { margin: 0; min-height: 20px; font-size: 13.5px; color: #ffb3b5; }
</style>
</head>
<body>
<form id="f" autocomplete="off">
  <h1>Locked</h1>
  <label for="c">Access code</label>
  <input id="c" type="password" autocomplete="current-password" autofocus required>
  <button id="b" type="submit">Unlock</button>
  <p id="e" role="alert"></p>
</form>
<script nonce="${nonce}">
  const f = document.getElementById('f'), c = document.getElementById('c'), b = document.getElementById('b'), e = document.getElementById('e');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    b.disabled = true; e.textContent = '';
    try {
      const r = await fetch('/api/panel/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: c.value }) });
      if (r.ok) { location.reload(); return; }
      e.textContent = (await r.json().catch(() => ({}))).error || 'Something went wrong';
    } catch { e.textContent = 'Cannot reach the server'; }
    c.value = ''; c.focus(); b.disabled = false;
  });
</script>
</body>
</html>`);
}
