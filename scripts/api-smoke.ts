/**
 * End-to-end API test for accounts, shop, payments (sandbox), reports, bans and the admin API.
 *   ADMIN_CODE=… npx tsx scripts/api-smoke.ts [baseUrl]
 * Needs a dev server (sandbox payments). The admin panel's access code comes from the ADMIN_CODE
 * environment variable only, so it never has to be written into a file.
 */
import { existsSync, readFileSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:3001';
const accessCode = process.env.ADMIN_CODE ?? '';
if (!accessCode) {
  console.error('Set ADMIN_CODE to the admin panel access code, e.g. ADMIN_CODE=… npx tsx scripts/api-smoke.ts');
  process.exit(2);
}

let failures = 0;
function check(name: string, cond: unknown, extra?: unknown): void {
  if (cond) console.log(`  ✔ ${name}`);
  else {
    failures++;
    console.log(`  ✖ ${name}`, extra ?? '');
  }
}

/** Pass PANEL as the token to call the admin API with the unlocked panel session. */
const PANEL: unique symbol = Symbol('panel');
let panelCookie = '';

async function call<T = Record<string, unknown>>(method: string, path: string, token?: string | typeof PANEL, body?: unknown): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token === PANEL) Object.assign(headers, { Cookie: panelCookie, 'X-Panel': '1' });
  else if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

type U = { token: string; user: { id: string; username: string; gems: number; inventory: string[] } };

console.log('Admin panel access');
const wrong = await call('POST', '/panel/unlock', undefined, { code: 'definitely-not-the-code' });
check('wrong access code is rejected', wrong.status === 401, wrong.status);
const unlockRes = await fetch(`${base}/api/panel/unlock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: accessCode }) });
const setCookie = unlockRes.headers.getSetCookie().find((c) => c.startsWith('rl_panel='));
panelCookie = setCookie?.split(';')[0] ?? '';
check('access code unlocks the panel (HttpOnly, SameSite=Strict cookie)', unlockRes.status === 200 && /HttpOnly/i.test(setCookie ?? '') && /SameSite=Strict/i.test(setCookie ?? ''), unlockRes.status);
const admin: typeof PANEL = PANEL;
const meRes = await call<{ role: string; username: string }>('GET', '/admin/me', admin);
check('panel session acts as the panel owner (admin)', meRes.data.role === 'admin', meRes.data);
const noHeader = await fetch(`${base}/api/admin/me`, { headers: { Cookie: panelCookie } });
check('admin API refuses requests without the X-Panel header (CSRF guard)', noHeader.status === 401, noHeader.status);

const guestA = (await call<U>('POST', '/auth/guest')).data;
const guestB = (await call<U>('POST', '/auth/guest')).data;
const forbidden = await call('GET', '/admin/overview', guestA.token);
check('a game login cannot use the admin API', forbidden.status === 401, forbidden.status);
if (existsSync('.dev-admin.local')) {
  // An account with the admin *role* still can't get in without the code.
  const staff = JSON.parse(readFileSync('.dev-admin.local', 'utf8')) as { username: string; password: string };
  const staffLogin = await call<U>('POST', '/auth/login', undefined, staff);
  const staffTry = await fetch(`${base}/api/admin/me`, { headers: { Authorization: `Bearer ${staffLogin.data.token}`, 'X-Panel': '1' } });
  check('even an admin-role game account needs the access code', staffTry.status === 401, staffTry.status);
}

console.log('Catalog');
const catalog = await call<{ items: { id: string; category: string; active: boolean }[]; packs: { id: string }[]; payments: { provider: string } }>('GET', '/catalog');
check('catalog lists 100+ items', catalog.data.items.length >= 100, catalog.data.items.length);
check('catalog has gem packs', catalog.data.packs.length >= 5);
check('sandbox payments in dev', catalog.data.payments.provider === 'sandbox', catalog.data.payments);
const cats = new Set(catalog.data.items.map((i) => i.category));
check('new categories present (trail/celebration/title/frame)', ['trail', 'celebration', 'title', 'frame'].every((c) => cats.has(c)));

console.log('Shop & equip');
const buy = await call<{ user: U['user'] }>('POST', '/shop/buy', guestA.token, { itemId: 'title_landlord' });
check('buy a title', buy.status === 200 && buy.data.user.inventory.includes('title_landlord'), buy.data);
const equip = await call<{ user: { equipped: { title: string | null } } }>('POST', '/shop/equip', guestA.token, { itemId: 'title_landlord' });
check('equip title', equip.data.user?.equipped.title === 'title_landlord', equip.data);
const unequip = await call<{ user: { equipped: { title: string | null } } }>('POST', '/shop/unequip', guestA.token, { slot: 'title' });
check('unequip title', unequip.data.user?.equipped.title === null, unequip.data);

console.log('Sandbox payment → refund');
const before = (await call<{ user: U['user'] }>('GET', '/me', guestA.token)).data.user.gems;
const checkout = await call<{ paymentId: string; url: string | null }>('POST', '/payments/checkout', guestA.token, { packId: 'gems_1100' });
check('create checkout', checkout.status === 200 && checkout.data.paymentId, checkout.data);
const done = await call<{ user: U['user'] }>('POST', `/payments/${checkout.data.paymentId}/sandbox-complete`, guestA.token);
check('sandbox payment credits 1,100 gems', done.data.user?.gems === before + 1100, { before, after: done.data.user?.gems });
const again = await call('POST', `/payments/${checkout.data.paymentId}/sandbox-complete`, guestA.token);
check('cannot complete twice', again.status === 400);
const pays = await call<{ rows: { id: string; status: string }[] }>('GET', `/admin/payments?q=${checkout.data.paymentId}`, admin);
check('admin sees the payment as paid', pays.data.rows[0]?.status === 'paid', pays.data);
const refund = await call('POST', `/admin/payments/${checkout.data.paymentId}/refund`, admin);
check('admin refund', refund.status === 200, refund.data);
const afterRefund = (await call<{ user: U['user'] }>('GET', '/me', guestA.token)).data.user.gems;
check('refund removes the gems', afterRefund === before, { before, afterRefund });

console.log('Reports & moderation');
const rep = await call('POST', '/reports', guestA.token, { targetId: guestB.user.id, reason: 'harassment', details: 'smoke test report' });
check('player can report another player', rep.status === 200, rep.data);
const reports = await call<{ rows: { id: string; targetId: string; status: string }[] }>('GET', '/admin/reports?status=open', admin);
const myReport = reports.data.rows.find((r) => r.targetId === guestB.user.id);
check('admin sees the open report', !!myReport);
const resolved = await call<{ report: { status: string } }>('PATCH', `/admin/reports/${myReport?.id}`, admin, { status: 'resolved', resolution: 'warned' });
check('admin resolves the report', resolved.data.report?.status === 'resolved', resolved.data);
const one = await call<{ report: { id: string; resolution: string } }>('GET', `/admin/reports/${myReport?.id}`, admin);
check('admin opens a single report', one.data.report?.id === myReport?.id && one.data.report?.resolution === 'warned', one.data);
const missing = await call('GET', '/admin/reports/rep_does_not_exist', admin);
check('unknown report is a 404', missing.status === 404, missing.status);

const ban = await call('POST', `/admin/players/${guestB.user.id}/ban`, admin, { reason: 'smoke test', hours: 1 });
check('admin bans a player', ban.status === 200, ban.data);
const bannedMe = await call('GET', '/me', guestB.token);
check('banned player is signed out (session revoked)', bannedMe.status === 401 || bannedMe.status === 403, bannedMe.status);
await call('POST', `/admin/players/${guestB.user.id}/unban`, admin);
const detail = await call<{ banned: boolean; bans: unknown[] }>('GET', `/admin/players/${guestB.user.id}`, admin);
check('unban clears the ban (history kept)', detail.data.banned === false && detail.data.bans.length === 1, detail.data);

console.log('Gems & items from admin');
const gems = await call<{ gems: number }>('POST', `/admin/players/${guestA.user.id}/gems`, admin, { delta: 500, reason: 'smoke test' });
check('admin grants gems', gems.data.gems === afterRefund + 500, gems.data);
const grant = await call<{ inventory: string[] }>('POST', `/admin/players/${guestA.user.id}/items`, admin, { itemId: 'token_crown' });
check('admin grants an item', grant.data.inventory?.includes('token_crown'), grant.data);

console.log('Catalog management');
const created = await call<{ item: { id: string } }>('POST', '/admin/items', admin, {
  category: 'title',
  name: 'Smoke Tester',
  price: 123,
  rarity: 'rare',
  data: { text: 'Smoke Tester', color: '#C6FF3D' },
});
check('admin creates a title item', created.status === 200 && created.data.item?.id, created.data);
const cat2 = await call<{ items: { id: string; price: number }[] }>('GET', '/catalog');
check('new item appears in the shop catalog', cat2.data.items.some((i) => i.id === created.data.item?.id));
const priced = await call<{ item: { price: number } }>('PATCH', `/admin/items/${created.data.item?.id}`, admin, { price: 456 });
check('admin changes the price', priced.data.item?.price === 456, priced.data);
const del = await call<{ result: string }>('DELETE', `/admin/items/${created.data.item?.id}`, admin);
check('admin deletes a custom item', del.data.result === 'deleted', del.data);
const badItem = await call('POST', '/admin/items', admin, { category: 'dice', name: 'Broken', price: 1, rarity: 'common', data: { body: {} } });
check('invalid item data is rejected', badItem.status === 400);

console.log('Settings');
const s0 = (await call<{ settings: { economy: { dailyReward: number } } }>('GET', '/admin/settings', admin)).data.settings;
const s1 = await call<{ settings: { economy: { dailyReward: number } } }>('PUT', '/admin/settings', admin, { economy: { dailyReward: 777 } });
check('admin updates economy settings', s1.data.settings?.economy.dailyReward === 777, s1.data);
await call('PUT', '/admin/settings', admin, { economy: { dailyReward: s0.economy.dailyReward } });

console.log('Accounts: register → forgot → reset');
const uname = `smk${Date.now().toString(36).slice(-6)}`;
const reg = await call<U>('POST', '/auth/register', undefined, { username: uname, password: 'secret123', email: `${uname}@example.com` });
check('register with email', reg.status === 200, reg.data);
const forgot = await call('POST', '/auth/forgot', undefined, { login: uname });
check('forgot password accepted', forgot.status === 200);
const outbox = await call<{ rows: { to: string; subject: string; body: string }[] }>('GET', '/admin/outbox', admin);
const mail = outbox.data.rows.find((m) => m.to === `${uname}@example.com` && m.subject.toLowerCase().includes('reset'));
const verifyMail = outbox.data.rows.find((m) => m.to === `${uname}@example.com` && m.subject.toLowerCase().includes('confirm'));
check('reset + verification emails in the outbox', !!mail && !!verifyMail);
const token = mail?.body.match(/reset=([A-Za-z0-9_-]+)/)?.[1];
const reset = await call('POST', '/auth/reset', undefined, { token, password: 'newsecret456' });
check('reset password with emailed token', reset.status === 200, reset.data);
const relogin = await call('POST', '/auth/login', undefined, { username: uname, password: 'newsecret456' });
check('sign in with the new password', relogin.status === 200, relogin.data);
const vtoken = verifyMail?.body.match(/verify=([A-Za-z0-9_-]+)/)?.[1];
const verify = await call('POST', '/auth/verify', undefined, { token: vtoken });
check('verify email with emailed token', verify.status === 200, verify.data);

console.log('Admin read endpoints');
for (const path of ['/admin/overview', '/admin/players', '/admin/items', '/admin/packs', '/admin/bans', '/admin/rooms', '/admin/matches', '/admin/audit', '/admin/chat', '/admin/system']) {
  const r = await call('GET', path, admin);
  check(`GET ${path}`, r.status === 200, r.data);
}
const auditBans = await call<{ rows: { action: string }[]; total: number }>('GET', '/admin/audit?q=player.ban', admin);
check('audit log filters by action', auditBans.data.total > 0 && auditBans.data.rows.every((a) => a.action.includes('player.ban')), auditBans.data);
const sys = await call<{ dbBytes: number }>('GET', '/admin/system', admin);
check('system info counts the database size', sys.data.dbBytes > 4096, sys.data);

console.log('Locking the panel');
const ownerEdit = await call('PATCH', `/admin/players/${meRes.data && (await call<{ id: string }>('GET', '/admin/me', admin)).data.id}`, admin, { role: 'player' });
check('the panel owner account cannot be edited from the panel', ownerEdit.status === 403, ownerEdit.status);
const locked = await fetch(`${base}/api/panel/lock`, { method: 'POST', headers: { Cookie: panelCookie, 'X-Panel': '1', 'Content-Type': 'application/json' }, body: '{}' });
const after = await call('GET', '/admin/me', admin);
check('locking ends the panel session', locked.status === 200 && after.status === 401, { locked: locked.status, after: after.status });

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
