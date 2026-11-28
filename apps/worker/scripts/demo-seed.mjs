#!/usr/bin/env node
import { spawn, execFileSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hashPassword } from '../src/password.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const configPath = join(root, 'wrangler.jsonc');
const binding = 'DEMO_DB';
const environment = 'demo';
const databaseName = 'scholarity-demo';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nil = '00000000-0000-0000-0000-000000000000';
const usage = 'Usage: pnpm <seed:demo|password:set> --local | --remote --expect-db <demo-database-uuid>';
const require = createRequire(import.meta.url);

export const accounts = [
  { id: 'bca28145-2d60-40a5-8f03-187335c29a01', email: 'organizer@scholarity.invalid', name: 'Demo Organizer', role: 'admin', verification: 'verified' },
  { id: 'bca28145-2d60-40a5-8f03-187335c29a02', email: 'student.one@scholarity.invalid', name: 'Demo Student One', role: 'student', verification: 'pending' },
  { id: 'bca28145-2d60-40a5-8f03-187335c29a03', email: 'student.two@scholarity.invalid', name: 'Demo Student Two', role: 'student', verification: 'pending' },
];

export function parseTarget(args) {
  if (args.length === 1 && args[0] === '--local') return { remote: false };
  if (args.length === 3 && args[0] === '--remote' && args[1] === '--expect-db' && uuid.test(args[2]) && args[2].toLowerCase() !== nil) {
    return { remote: true, expectedId: args[2].toLowerCase() };
  }
  throw new Error(usage);
}

export function validateTarget(config, target) {
  const databases = config.d1_databases;
  const db = databases?.[0];
  if (config.vars?.APP_ENV !== environment || config.vars?.DEMO_AUTH_MODE !== 'seeded'
      || (config.vars?.DEMO_CREDENTIALS ?? 'password') !== 'password'
      || databases?.length !== 1 || db.binding !== binding || db.database_name !== databaseName
      || !uuid.test(db.database_id) || db.remote === true
      || (db.preview_database_id != null && db.preview_database_id !== db.database_id)) {
    throw new Error(`Refusing configuration: ${environment} must contain only ${binding} pointing to ${databaseName}, in seeded password mode.`);
  }
  const configuredId = db.database_id.toLowerCase();
  if (target.remote && (configuredId === nil || configuredId !== target.expectedId)) {
    throw new Error('Refusing remote operation: the expected UUID must match the configured, non-placeholder demo UUID.');
  }
  return configuredId;
}

const quoted = (s) => `'${s.replaceAll("'", "''")}'`;

export function accountSql(hashes) {
  if (hashes.length !== accounts.length || hashes.some((hash) => typeof hash !== 'string' || !hash.length)) {
    throw new Error('Missing organizer-issued password hashes.');
  }
  const values = accounts.map((account, i) => `(${[account.id, account.email, hashes[i], account.name, account.role, account.verification].map(quoted).join(', ')})`);
  // One statement, so any ID/email/role collision aborts all account writes.
  // Only a row matching all three identity attributes is an idempotent rerun.
  return `WITH wanted (id, email, password_hash, display_name, role_name, verification_status) AS (
  VALUES ${values.join(',\n  ')}
)
INSERT INTO users (id, email, password_hash, role_id, display_name, verification_status, email_verified_at)
SELECT CASE WHEN EXISTS (
    SELECT 1 FROM users u
    WHERE (u.id = w.id OR u.email = w.email)
      AND NOT (u.id = w.id AND u.email = w.email COLLATE BINARY AND u.role_id = r.id)
  ) THEN NULL ELSE w.id END,
  w.email, w.password_hash, r.id, w.display_name, w.verification_status,
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM wanted w LEFT JOIN roles r ON r.name = w.role_name
WHERE 1
ON CONFLICT(id) DO NOTHING;
`;
}

// An intervening reset, changed identity, or missing revocation migration must
// never yield a partial reset. The migration's trigger runs in this statement.
export function resetPasswordSql({ id, email, session_version }, hash) {
  if (!uuid.test(id) || !Number.isSafeInteger(session_version) || session_version < 0) throw new Error('Invalid existing account.');
  return `UPDATE users SET password_hash=${quoted(hash)}, session_version=session_version+1,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE id=${quoted(id)} AND email=${quoted(email)} AND session_version=${session_version}
    AND EXISTS (SELECT 1 FROM sqlite_master WHERE type='trigger' AND tbl_name='users' AND name='revoke_refresh_on_credential_rotation');`;
}

function privateTerminal() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stderr.isTTY
      || ['CI', 'CONTINUOUS_INTEGRATION', 'BUILD_NUMBER', 'RUN_ID'].some((name) => process.env[name])) {
    throw new Error('Use a private interactive terminal, not CI or redirected output.');
  }
}

function terminalPrompt() {
  const muted = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const reader = createInterface({ input: process.stdin, output: muted, terminal: true, historySize: 0 });
  const controller = new AbortController();
  reader.on('SIGINT', () => controller.abort());
  reader.on('close', () => controller.abort());
  return {
    async read(message) {
      process.stderr.write(message);
      try {
        return await reader.question('', { signal: controller.signal });
      } finally {
        process.stderr.write('\n');
      }
    },
    close: () => reader.close(),
  };
}

async function restrictDirectory(dir) {
  if (process.platform !== 'win32') {
    await chmod(dir, 0o700);
    return;
  }
  // chmod's POSIX owner bits do not restrict ACLs on Windows. Install an
  // explicit owner SID ACL on the empty directory before writing any hashes.
  const win = process.env.SystemRoot || 'C:\\Windows';
  const systemTool = (name) => join(win, 'System32', `${name}.exe`);
  const identity = execFileSync(systemTool('whoami'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const sid = identity.match(/\bS-1-(?:\d+-)+\d+\b/)?.[0];
  if (!sid) throw new Error('Cannot protect the temporary SQL file.');
  execFileSync(systemTool('icacls'), [dir, '/grant:r', `*${sid}:(OI)(CI)F`, '/inheritance:r'], { stdio: 'ignore' });
}

function lookup(wrangler, email) {
  const sql = `SELECT id,email,session_version,password_hash FROM users WHERE email=${quoted(email)}`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'WRANGLER_LOG'));
  let rows;
  try {
    const output = execFileSync(process.execPath, [...wrangler, '--json', '--command', sql], {
      cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','ignore'], env: { ...env, WRANGLER_SEND_METRICS: 'false' },
    });
    const [result] = JSON.parse(output);
    if (result?.success !== true || !Array.isArray(result.results)) throw new Error();
    rows = result.results;
  } catch { throw new Error('Could not read the account on the selected database.'); }
  if (rows.length !== 1) throw new Error('No matching existing account.');
  return rows[0];
}

async function applySql(wrangler, sql, checkTarget) {
  let child, dir;
  let interrupted = false;
  const interrupt = () => { interrupted = true; child?.kill(); };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    dir = await mkdtemp(join(tmpdir(), 'scholarity-password-'));
    await restrictDirectory(dir);
    const path = join(dir, 'accounts.sql');
    await writeFile(path, sql, { mode: 0o600, flag: 'wx' });
    checkTarget();
    if (interrupted) throw new Error('Operation canceled.');
    await new Promise((resolve, reject) => {
      child = spawn(process.execPath, [...wrangler, '--file', path, '--yes'], {
        cwd: root, stdio: 'ignore', windowsHide: true,
        env: { ...process.env, WRANGLER_LOG: 'none', WRANGLER_SEND_METRICS: 'false' },
      });
      child.once('error', reject);
      child.once('close', code => code === 0 && !interrupted ? resolve() : reject(new Error('Wrangler did not confirm completion. Check the target and migrations before retrying.')));
    });
  } finally {
    try { if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    finally { process.off('SIGINT', interrupt); process.off('SIGTERM', interrupt); }
  }
}

async function passwordFor(terminal, email) {
  const password = await terminal.read(`New password for ${email} (hidden): `);
  if (password.length < 12 || password.length > 128) throw new Error('Use a password of 12–128 characters.');
  if (password !== await terminal.read('Confirm password (hidden): ')) throw new Error('Password confirmation did not match.');
  return password;
}

async function main(args) {
  const reset = args[0] === '--set-password';
  if (reset) args = args.slice(1);
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(usage);
  const target = parseTarget(args);
  privateTerminal();
  const { unstable_readConfig } = await import('wrangler');
  const readConfig = () => validateTarget(unstable_readConfig({ config: configPath, env: environment }), target);
  const configuredId = readConfig();
  const checkTarget = () => { if (configuredId !== readConfig()) throw new Error('Database target changed; refusing to continue.'); };
  const pkgPath = require.resolve('wrangler/package.json');
  const wrangler = [join(dirname(pkgPath), require(pkgPath).bin.wrangler), 'd1', 'execute', binding,
    '--config', configPath, '--env', environment, target.remote ? '--remote' : '--local'];
  console.error(`Target: ${environment}/${binding} (${databaseName}: ${configuredId}, ${target.remote ? 'REMOTE' : 'local'}).`);
  const terminal = terminalPrompt();
  let before, hash, sql;
  try {
    if (target.remote && (await terminal.read('Re-enter the remote database UUID to confirm: ')).trim().toLowerCase() !== configuredId) {
      throw new Error('Remote target confirmation did not match.');
    }
    if (reset) {
      const email = (await terminal.read('Existing account email: ')).trim().toLowerCase();
      if (email.length > 254 || !/^[^\s@\p{C}]+@[^\s@\p{C}]+$/u.test(email)) throw new Error('Invalid email.');
      checkTarget();
      before = lookup(wrangler, email);
      if (await terminal.read(`Type RESET to set the password for ${email} and sign out its sessions: `) !== 'RESET') throw new Error('Reset canceled.');
      hash = await hashPassword(await passwordFor(terminal, email));
      sql = resetPasswordSql(before, hash);
    } else {
      const hashes = [], used = new Set();
      for (const {email} of accounts) {
        const password = await passwordFor(terminal, email);
        if (used.has(password)) throw new Error('Choose distinct passwords for the three fixture accounts.');
        used.add(password);
        hashes.push(await hashPassword(password));
      }
      used.clear();
      sql = accountSql(hashes) + '\n' + await readFile(new URL('./fixtures/demo-content.sql', import.meta.url), 'utf8');
    }
  } finally { terminal.close(); }
  await applySql(wrangler, sql, checkTarget);
  if (reset) {
    checkTarget();
    const after = lookup(wrangler, before.email);
    if (after.id !== before.id || after.session_version !== before.session_version + 1 || after.password_hash !== hash) {
      throw new Error('Cannot confirm reset. Check the revocation migration and whether another operator changed this account.');
    }
    console.error('Password set. Previous sessions for this account are revoked.');
  } else console.error('Seed applied. Existing matching fixture accounts kept their passwords.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.name === 'AbortError' ? 'Operation canceled.' : `Operation failed: ${error.message}`);
    process.exitCode = 1;
  });
}
