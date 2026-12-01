/**
 * Server-side admin tasks (work against DATA_DIR / ./data):
 *
 *   npm run admin -- set-code         set or change the admin panel's access code (asked for twice, hidden)
 *   npm run admin -- hash-code        print a hash of a code for the ADMIN_CODE_HASH env var instead
 *   npm run admin -- lock             sign out every open admin panel session
 *
 *   npm run admin -- create <username> <password> [--role admin|moderator|player] [--email you@example.com]
 *   npm run admin -- role <username> <admin|moderator|player>
 *   npm run admin -- password <username> <new-password>
 *   npm run admin -- list             accounts with a staff role
 *
 * The access code is read from the terminal without echoing, or from stdin when piped
 * (printf '%s' "$CODE" | npm run admin -- set-code). It is never written anywhere: only a salted
 * scrypt hash is stored.
 */
import { db } from '../server/src/db';
import { seedCatalog } from '../server/src/catalog';
import { codeProblem, hashAccessCode, ownerUser, setAccessCode } from '../server/src/panel';
import { createUser, getUserByName, hashPassword, revokeSessions, setPassword, USERNAME_RE } from '../server/src/users';
import type { Role } from '../shared/protocol';

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const positional = rest.filter((a, i) => !a.startsWith('--') && !rest[i - 1]?.startsWith('--'));
const ROLES: Role[] = ['admin', 'moderator', 'player'];

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

/** Read a line from the terminal without echoing it. */
function promptHidden(label: string): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(label);
  stdin.setRawMode?.(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let value = '';
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (c === '\u0003') {
          process.stdout.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1);
        else value += c;
      }
    };
    stdin.on('data', onData);
  });
}

async function readCode(confirm: boolean): Promise<string> {
  if (!process.stdin.isTTY) {
    let data = '';
    for await (const chunk of process.stdin) data += chunk;
    return data.replace(/\r?\n$/, '');
  }
  const code = await promptHidden('Access code: ');
  if (confirm && (await promptHidden('Repeat it:   ')) !== code) fail('The two codes don’t match');
  return code;
}

seedCatalog();

switch (cmd) {
  case 'set-code': {
    const code = await readCode(true);
    const problem = codeProblem(code);
    if (problem) fail(problem);
    setAccessCode(code);
    ownerUser(); // the account admin actions are attributed to
    console.log('✔ Access code set. Open /admin and enter it.');
    console.log('  Only a salted hash is stored. Every open panel session was signed out.');
    break;
  }
  case 'hash-code': {
    const code = await readCode(true);
    const problem = codeProblem(code);
    if (problem) fail(problem);
    console.log('Set this as ADMIN_CODE_HASH on the server (it overrides the code stored in the database):');
    console.log(hashAccessCode(code));
    break;
  }
  case 'lock': {
    const n = Number(db.prepare('DELETE FROM panel_sessions').run().changes);
    console.log(`✔ Signed out ${n} panel session${n === 1 ? '' : 's'}`);
    break;
  }
  case 'create': {
    const [username, password] = positional;
    const role = (flag('role') ?? 'player') as Role;
    if (!username || !password) fail('Usage: npm run admin -- create <username> <password> [--role admin|moderator|player]');
    if (!USERNAME_RE.test(username)) fail('Usernames are 3–16 letters, numbers or underscores');
    if (password.length < 8) fail('Use at least 8 characters');
    if (!ROLES.includes(role)) fail(`Role must be one of ${ROLES.join(', ')}`);
    const existing = getUserByName(username);
    if (existing) {
      setPassword(existing.id, hashPassword(password));
      db.prepare('UPDATE users SET role = ?, is_guest = 0 WHERE id = ?').run(role, existing.id);
      revokeSessions(existing.id);
      console.log(`✔ Updated ${username}: role=${role}, password reset`);
    } else {
      createUser({ username, passHash: hashPassword(password), isGuest: false, email: flag('email') ?? null, role });
      console.log(`✔ Created account "${username}" (${role}). It signs in to the game; the admin panel uses the access code.`);
    }
    break;
  }
  case 'role': {
    const [username, role] = positional as [string, Role];
    const user = username ? getUserByName(username) : undefined;
    if (!user) fail('User not found');
    if (!ROLES.includes(role)) fail(`Role must be one of ${ROLES.join(', ')}`);
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, user.id);
    console.log(`✔ ${user.username} is now ${role}`);
    break;
  }
  case 'password': {
    const [username, password] = positional;
    const user = username ? getUserByName(username) : undefined;
    if (!user) fail('User not found');
    if (!password || password.length < 6) fail('Password must be at least 6 characters');
    setPassword(user.id, hashPassword(password));
    revokeSessions(user.id);
    console.log(`✔ Password updated for ${user.username} (all sessions signed out)`);
    break;
  }
  case 'list': {
    const rows = db.prepare("SELECT username, role, email FROM users WHERE role IN ('admin', 'moderator') ORDER BY role, username").all() as {
      username: string;
      role: string;
      email: string | null;
    }[];
    if (!rows.length) console.log('No accounts with a staff role.');
    for (const r of rows) console.log(`${r.role.padEnd(10)} ${r.username.padEnd(18)} ${r.email ?? ''}`);
    break;
  }
  default:
    console.log(`Usage:
  npm run admin -- set-code     set or change the admin panel access code
  npm run admin -- hash-code    print a hash for the ADMIN_CODE_HASH env var
  npm run admin -- lock         sign out every admin panel session
  npm run admin -- create <username> <password> [--role admin|moderator|player] [--email you@example.com]
  npm run admin -- role <username> <admin|moderator|player>
  npm run admin -- password <username> <new-password>
  npm run admin -- list`);
}
process.exit(0);
