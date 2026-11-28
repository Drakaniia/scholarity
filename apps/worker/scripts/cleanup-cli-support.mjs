import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { validateTarget } from './demo-seed.mjs';

const execute = promisify(execFile);
export const root = fileURLToPath(new URL('../', import.meta.url));
export const configPath = join(root, 'wrangler.jsonc');
export const databaseName = 'scholarity-demo';
export const expectedTarget = Object.freeze({ name: databaseName, binding: 'DEMO_DB', environment: 'demo', uuid: 'b7ef8fdd-4288-4c54-9782-9fa3f5fd734c' });
export const cleanupVersion = 1;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isTimeTravelBookmark = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}$/i.test(value);
export const usage = 'Usage: cleanup:users -- (--local | --remote) [--dry-run | --apply] [--local-store ABSOLUTE_PATH] [--expect-db REVIEWED_UUID]';

export function parseCleanupArgs(args, env = process.env) {
  // pnpm --filter forwards a literal -- ahead of script arguments.
  if (args[0] === '--') args = args.slice(1);
  let remote, apply = false, localStore, expectDb;
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!['--local', '--remote', '--dry-run', '--apply', '--local-store', '--expect-db'].includes(arg) || seen.has(arg)) throw new Error(usage);
    seen.add(arg);
    if (arg === '--local') remote = false;
    else if (arg === '--remote') remote = true;
    else if (arg === '--apply') apply = true;
    else if (arg === '--dry-run') apply = false;
    else {
      if (++i >= args.length) throw new Error(usage);
      if (arg === '--local-store') localStore = args[i];
      else expectDb = args[i];
    }
  }
  if (remote === undefined || seen.has('--local') && seen.has('--remote') || seen.has('--dry-run') && seen.has('--apply')) throw new Error(usage);
  if (!remote && expectDb !== undefined) throw new Error('--expect-db is valid only with --remote.');
  if (remote && localStore !== undefined) throw new Error('--local-store is valid only with --local.');
  if (expectDb !== undefined && (!uuid.test(expectDb) || expectDb.toLowerCase() !== expectedTarget.uuid)) throw new Error('The reviewed target UUID does not match the reset allow-list.');
  if (localStore !== undefined && !isAbsolute(localStore)) throw new Error('--local-store must be an absolute, isolated path.');
  const ci = ['CI', 'CONTINUOUS_INTEGRATION', 'BUILD_NUMBER', 'RUN_ID'].some(key => env[key]);
  if (ci && remote && env.SCHOLARITY_RESET_TARGET?.toLowerCase() !== expectedTarget.uuid) throw new Error('CI requires SCHOLARITY_RESET_TARGET to identify the reviewed database.');
  if (ci && apply && env.SCHOLARITY_RESET_APPLY !== 'nonseed-v1') throw new Error('CI apply requires the explicit SCHOLARITY_RESET_APPLY=nonseed-v1 control.');
  return { remote, apply, localStore: localStore && resolve(localStore), expectedId: expectDb?.toLowerCase() };
}

export function validateCleanupConfig(config, target) {
  // The allow-list explicitly selects production without allowing a config
  // edit to redirect deletion to a different database.
  if (config.vars?.DEMO_MAINTENANCE !== 'false') throw new Error('Checked-in maintenance mode must default to false.');
  return validateTarget(config, { remote: target.remote, expectedId: target.expectedId ?? expectedTarget.uuid });
}


export async function wrangler(node, args, { input, allowFailure = false } = {}) {
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
  delete env.WRANGLER_LOG; // --json responses are emitted through Wrangler's logger.
  try {
    if (input === undefined) {
      const { stdout } = await execute(node, args, { cwd: root, env, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
      return stdout;
    }
    return await new Promise((resolvePromise, reject) => {
      const child = spawn(node, args, { cwd: root, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let output = '', errors = '';
      child.stdout.on('data', chunk => { output += chunk; });
      child.stderr.on('data', chunk => { if (errors.length < 8192) errors += chunk; });
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolvePromise(output) : reject(new Error(`Wrangler exited with status ${code}: ${errors.slice(0, 1000)}`)));
      child.stdin.end(input);
    });
  } catch (error) {
    if (allowFailure) return null;
    // Never relay a command's captured output: Wrangler may include account
    // details or database rows in diagnostics.
    throw new Error(`Wrangler ${String(args[1] ?? 'command')} failed (${error.code ?? 'nonzero exit'}).`, { cause: error });
  }
}

export function privateDataRoot() {
  const base = process.platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_STATE_HOME;
  if (base && isAbsolute(base)) return join(base, 'Scholarity', 'account-reset');
  if (process.platform !== 'win32') return join(homedir(), '.local', 'state', 'scholarity', 'account-reset');
  throw new Error('Cannot locate a private platform application-data directory.');
}
export function localD1Root() { return join(privateDataRoot(), 'isolated-local-d1'); }

export async function createRemoteBindingConfig(serviceBinding = false) {
  const path = serviceBinding ? join(root, 'wrangler.student.jsonc') : configPath;
  const config = JSON.parse(await readFile(path, 'utf8'));
  if (serviceBinding) {
    if (config.name !== 'scholarity' || config.services?.length !== 1 || config.services[0]?.binding !== 'API' || config.services[0]?.service !== 'scholarity-api-demo') throw new Error('The API service binding is not the reviewed target.');
    config.services[0].remote = true;
  } else {
    validateCleanupConfig(config.env?.demo, { remote: true });
    config.env.demo.d1_databases[0].remote = true;
  }
  const directory = await mkdtemp(join(tmpdir(), 'scholarity-reset-binding-'), { mode: 0o700 });
  const file = join(directory, 'wrangler.jsonc');
  await writeFile(file, JSON.stringify(config), { flag: 'wx', mode: 0o600 });
  await restrict(directory, true);
  await restrict(file);
  return { path: file, dispose: () => rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) };
}

export function validateOwnerAcl(stdout, identity) {
  const owner = identity.match(/\"([^\"]+)\"/)?.[1]?.toLowerCase();
  const sid = identity.match(/\bS-1-(?:\d+-)+\d+\b/)?.[0]?.toLowerCase();
  const acl = stdout.split(/\r?\n/).map(line => line.trim().match(/^(.*):((?:\([^)]+\))+)$/)).filter(Boolean);
  return Boolean(owner && sid && acl.length) && acl.every(([, rawPrincipal, permissions]) => {
    const principal = rawPrincipal.trim().toLowerCase();
    const rights = permissions.match(/\([^)]+\)/g) ?? [];
    return (principal === owner || principal.endsWith(owner) || principal === `*${sid}` || principal.endsWith(`*${sid}`)) && rights.includes('(F)')
      && rights.every(right => ['(OI)', '(CI)', '(F)'].includes(right));
  });
}

async function restrict(path, directory = false) {
  if (process.platform !== 'win32') { await chmod(path, directory ? 0o700 : 0o600); return; }
  const win = process.env.SystemRoot || 'C:\\Windows';
  const tool = name => join(win, 'System32', `${name}.exe`);
  const identity = await execute(tool('whoami'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  const sid = identity.stdout.match(/\bS-1-(?:\d+-)+\d+\b/)?.[0];
  if (!sid) throw new Error('Cannot determine the owner SID for protected artifacts.');
  const permission = directory ? `*${sid}:(OI)(CI)F` : `*${sid}:F`;
  await execute(tool('icacls'), [path, '/grant:r', permission, '/inheritance:r'], { windowsHide: true });
  const { stdout } = await execute(tool('icacls'), [path], { encoding: 'utf8', windowsHide: true });
  if (!validateOwnerAcl(stdout, identity.stdout)) throw new Error('Protected artifact has an unexpected or inherited ACL.');
}
export async function createRunDirectory(runId) {
  if (!uuid.test(runId)) throw new Error('Invalid run identifier.');
  const base = privateDataRoot();
  await mkdir(base, { recursive: true, mode: 0o700 });
  await restrict(base, true);
  const dir = join(base, runId);
  await mkdir(dir, { recursive: false, mode: 0o700 });
  await restrict(dir, true);
  return dir;
}
export async function protectFile(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size === 0) throw new Error('Expected a non-empty regular file.');
  await restrict(path);
}
export async function writeReport(dir, name, report) {
  if (!/^report(?:-[a-z]+)?\.json$/.test(name)) throw new Error('Invalid report name.');
  const path = join(dir, name);
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  await restrict(path);
  return path;
}

async function taskDate() {
  let expiry = new Date(Date.now() + 24 * 60 * 60 * 1000 + 60_000);
  if (expiry.getHours() === 23 && expiry.getMinutes() >= 49) expiry = new Date(expiry.getTime() + 12 * 60_000);
  const pad = n => String(n).padStart(2, '0');
  const end = new Date(expiry.getTime() + 11 * 60_000);
  const day = value => `${pad(value.getMonth() + 1)}/${pad(value.getDate())}/${value.getFullYear()}`;
  return { expiry: expiry.toISOString(), date: day(expiry), time: `${pad(expiry.getHours())}:${pad(expiry.getMinutes())}`, endTime: `${pad(end.getHours())}:${pad(end.getMinutes())}` };
}
export async function scheduleExpiry(exportPath, runId, runner = execute) {
  if (process.platform !== 'win32') throw new Error('The required unattended 24-hour export expiry is supported only through the current Windows user task scheduler.');
  const { SystemRoot = 'C:\\Windows' } = process.env;
  const scheduler = join(SystemRoot, 'System32', 'schtasks.exe');
  const command = join(SystemRoot, 'System32', 'cmd.exe');
  const name = `Scholarity\\AccountReset-${runId}`;
  const { date, time, endTime, expiry } = await taskDate();
  const action = `"${command}" /d /c del /q "${exportPath}"`;
  await runner(scheduler, ['/Create', '/TN', name, '/TR', action, '/SC', 'ONCE', '/SD', date, '/ST', time, '/ET', endTime, '/RL', 'LIMITED', '/Z', '/F'], { windowsHide: true });
  const { stdout } = await runner(scheduler, ['/Query', '/TN', name, '/FO', 'LIST', '/V'], { encoding: 'utf8', windowsHide: true });
  if (!stdout.includes(name) || !stdout.includes(exportPath) || !/Delete Task If Not Rescheduled:\s*(?:Enabled|PT[0-9]+S)/i.test(stdout)) {
    await runner(scheduler, ['/Delete', '/TN', name, '/F'], { windowsHide: true }).catch(() => {});
    throw new Error('Could not verify the one-shot export deletion task.');
  }
  return { expiry, taskName: name, scheduled: true };
}

export async function cancelExpiry(taskName) {
  if (process.platform !== 'win32' || !/^Scholarity\\AccountReset-[0-9a-f-]{36}$/i.test(taskName)) return;
  const scheduler = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe');
  await execute(scheduler, ['/Delete', '/TN', taskName, '/F'], { windowsHide: true });
}

export async function validateExport(path) {
  await protectFile(path);
  const bytes = await readFile(path);
  const text = bytes.toString('utf8');
  if (bytes.length < 1000 || !/\bCREATE TABLE\b/i.test(text) || !/\bINSERT INTO\b/i.test(text)) throw new Error('The D1 export does not contain both schema and data.');
  for (const id of ['bca28145-2d60-40a5-8f03-187335c29a01', 'bca28145-2d60-40a5-8f03-187335c29a02', 'bca28145-2d60-40a5-8f03-187335c29a03']) {
    if (!text.includes(id)) throw new Error('The D1 export is missing a required fixture identity.');
  }
  return { path, byteCount: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export function redactReport(value) {
  const text = JSON.stringify(value, (key, entry) => {
    if (key === 'bytes' && typeof entry !== 'number') throw new Error('Report attempted to include raw bytes.');
    return entry;
  });
  for (const field of ['password_hash', 'email', 'accessToken', 'refreshToken', 'token_hash', 'body', 'JWT_SECRET']) {
    if (text.includes(`"${field}"`)) throw new Error(`Report attempted to include prohibited field ${field}.`);
  }
  if (/(?:^|[^\w.+-])[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}(?:[^\w.-]|$)/.test(text)) throw new Error('Report contains an email-like value.');
  return value;
}
