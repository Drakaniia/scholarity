#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  cancelExpiry, cleanupVersion, configPath, createRemoteBindingConfig, databaseName, expectedTarget,
  isTimeTravelBookmark, localD1Root, parseCleanupArgs, redactReport, root,
  scheduleExpiry, usage, validateCleanupConfig, validateExport, createRunDirectory,
  wrangler, writeReport,
} from './cleanup-cli-support.mjs';
import { discoverPlan, buildAtomicStatements, verifyCleanState } from './cleanup-plan.mjs';

const require = createRequire(import.meta.url);
const service = 'scholarity-api-demo';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const jsonHeaders = { 'Content-Type': 'application/json', 'User-Agent': 'Scholarity-account-reset/1' };

async function processRunner() {
  const pkg = require.resolve('wrangler/package.json');
  return [join(dirname(pkg), require(pkg).bin.wrangler)];
}
export function selectCurrentDeployment(output) {
  if (!Array.isArray(output)) throw new Error('Invalid Worker deployment history.');
  const current = output.filter(item => item.versions?.length === 1 && item.versions[0]?.percentage === 100 && Number.isFinite(Date.parse(item.created_on)))
    .sort((a, b) => Date.parse(a.created_on) - Date.parse(b.created_on)).at(-1);
  const id = current?.versions[0]?.version_id;
  if (typeof id !== 'string') throw new Error('Cannot identify the unique active API Worker deployment.');
  return id;
}
async function currentDeployment(binary) {
  return selectCurrentDeployment(JSON.parse(await wrangler(process.execPath, [...binary, 'deployments', 'list', '--name', service, '--json'])));
}
async function targetMetadata(binary) {
  const info = JSON.parse(await wrangler(process.execPath, [...binary, 'd1', 'info', databaseName, '--json']));
  if (info.uuid?.toLowerCase() !== expectedTarget.uuid || info.name !== databaseName || info.jurisdiction !== null || info.read_replication?.mode !== 'disabled') {
    throw new Error('Remote D1 target metadata does not match the reviewed production target.');
  }
  return info;
}
function deploymentChanged(before, after) {
  return typeof before === 'string' && before !== after;
}
async function deployMaintenance(binary, enabled) {
  await wrangler(process.execPath, [...binary, 'deploy', '--config', configPath, '--env', 'demo', '--strict', '--var', `DEMO_MAINTENANCE:${enabled}`, '--message', `Account reset maintenance ${enabled ? 'enabled' : 'restored'}`]);
}
async function json(response) {
  const value = await response.json();
  return { status: response.status, value };
}
async function waitForHealth(api, maintenance, attempts = 30, allowLegacyNormal = false) {
  let status, value;
  for (let i = 0; i < attempts; i++) {
    try {
      ({status, value} = await json(await api.fetch('https://maintenance.invalid/api/health')));
      if (status === 200 && value.ok === true && (value.maintenance === maintenance || allowLegacyNormal && !maintenance && value.maintenance === undefined)) return;
    } catch { /* retry while the new Worker version becomes active */ }
    await pause(1000);
  }
  throw new Error(`Health check did not confirm maintenance=${maintenance}.`);
}
async function proveRemoteRollback(db) {
  const bucket = `cleanup-atomic-probe-${randomUUID()}`;
  const statements = [
    db.prepare('INSERT INTO rate_limits(bucket,count,expires_at) VALUES(?,1,?)').bind(bucket, '2099-01-01T00:00:00.000Z'),
    db.prepare('INSERT INTO rate_limits(bucket,count,expires_at) VALUES(?,2,?)').bind(bucket, '2099-01-01T00:00:00.000Z'),
  ];
  let rejected = false;
  try { await db.batch(statements); } catch { rejected = true; }
  if (!rejected) throw new Error('The deliberate D1 rollback proof was not rejected; no account mutation is allowed.');
  if ((await db.prepare('SELECT COUNT(*) n FROM rate_limits WHERE bucket=?').bind(bucket).first()).n !== 0) throw new Error('D1 did not roll back the injected atomicity probe; no account mutation is allowed.');
  return { rejectedInjectedFailure: true, noPartialMarker: true };
}

async function maintenanceRejected(api) {
  const response = await api.fetch('https://maintenance.invalid/api/auth/logout', { method: 'POST', headers: jsonHeaders, body: '{}' });
  const body = await json(response);
  if (body.status !== 503 || body.value?.error?.code !== 'maintenance') throw new Error('The deployed Worker did not reject a representative write.');
}
async function assertWritable(api) {
  const response = await api.fetch('https://maintenance.invalid/api/auth/logout', { method: 'POST', headers: jsonHeaders, body: '{}' });
  if (response.status !== 204) throw new Error('Normal write routing was not restored.');
}

async function smoke(api) {
  const password = `reset-smoke-${randomUUID()}-${randomUUID()}`;
  const email = `smoke-${randomUUID()}@example.invalid`;
  const request = (path, init = {}) => api.fetch(`https://maintenance.invalid/api${path}`, init);
  const post = (path, body, token) => request(path, { method: 'POST', headers: { ...jsonHeaders, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  let stage = 'registration';
  const assertStatus = async (response, expected) => {
    if (response.status !== expected) throw new Error(`Synthetic authentication ${stage} returned unexpected HTTP ${response.status}.`);
    return response;
  };
  const registered = await (await assertStatus(await post('/auth/register', { email, password, displayName: 'Synthetic Reset Check', consent: true }), 201)).json();
  if (!registered.accessToken || !registered.refreshToken || registered.user?.role !== 'student' || registered.user?.emailVerified !== false) throw new Error('Synthetic signup response is incomplete.');
  stage = 'duplicate-registration';
  await assertStatus(await post('/auth/register', { email, password, displayName: 'Synthetic Reset Check', consent: true }), 409);
  stage = 'login';
  const signedIn = await (await assertStatus(await post('/auth/login', { email, password }), 200)).json();
  stage = 'authenticated-profile';
  const me = await assertStatus(await request('/auth/me', { headers: { Authorization: `Bearer ${signedIn.accessToken}` } }), 200);
  if ((await me.json()).id !== registered.user.id) throw new Error('Synthetic authenticated profile belongs to an unexpected user.');
  stage = 'refresh-rotation';
  const rotated = await (await assertStatus(await post('/auth/refresh', { refreshToken: signedIn.refreshToken }), 200)).json();
  stage = 'old-token-rejection';
  await assertStatus(await post('/auth/refresh', { refreshToken: signedIn.refreshToken }), 401);
  // Reuse intentionally revokes this entire token family. Do not use either
  // the old or replacement token after proving that rejection.
  if (!rotated.accessToken || !rotated.refreshToken || rotated.refreshToken === signedIn.refreshToken) throw new Error('Synthetic refresh did not return a rotated session.');
  return { registered: true, signedIn: true, profile: true, refreshRotation: true, tokenReuseRejected: true };
}

async function run(args) {
  const target = parseCleanupArgs(args);
  const runId = randomUUID();
  const mode = target.apply ? 'apply' : 'dry-run';
  let phase = 'target-validation';
  console.log(`Target: ${databaseName} (${expectedTarget.uuid}) ${target.remote ? 'REMOTE' : 'LOCAL'}; mode: ${mode}; run: ${runId}`);
  const { unstable_readConfig } = require('wrangler');
  const readConfig = () => validateCleanupConfig(unstable_readConfig({ config: configPath, env: 'demo' }), target);
  const configuredId = readConfig();
  if (target.remote && configuredId !== expectedTarget.uuid) throw new Error('Configured D1 target is outside the reviewed allow-list.');
  const binary = await processRunner();
  if (target.remote) {
    await wrangler(process.execPath, [...binary, 'whoami']);
    await targetMetadata(binary);
    const bookmark = JSON.parse(await wrangler(process.execPath, [...binary, 'd1', 'time-travel', 'info', databaseName, '--json']));
    if (!isTimeTravelBookmark(bookmark.bookmark)) throw new Error('Time Travel did not return a usable bookmark.');
  }
  const persistent = target.remote ? undefined : { path: target.localStore ?? localD1Root() };
  const { getPlatformProxy } = require('wrangler');
  // The CommonJS entry avoids the remote proxy's ESM require incompatibility.
  const remoteConfigs = [];
  if (target.remote) remoteConfigs.push(await createRemoteBindingConfig());
  let platform;
  try {
    platform = await getPlatformProxy({ configPath: remoteConfigs[0]?.path ?? configPath, environment: 'demo', remoteBindings: target.remote, ...(persistent ? { persist: persistent } : {}) });
  } catch (error) { await Promise.all(remoteConfigs.map(config => config.dispose())); throw error; }
  const db = platform.env.DEMO_DB;
  if (!db || typeof db.batch !== 'function') { await platform.dispose(); await Promise.all(remoteConfigs.map(config => config.dispose())); throw new Error('The selected target does not provide an atomic D1 binding; refusing fallback.'); }
  if (target.remote) {
    const { meta } = await db.prepare('SELECT 1 AS target_guard').all();
    if (meta.served_by !== 'v3-prod' || meta.served_by_primary !== true) { await platform.dispose(); await Promise.all(remoteConfigs.map(config => config.dispose())); throw new Error('The D1 binding is not production-primary; refusing local fallback or stale recovery reads.'); }
  }
  let api, apiPlatform, localVars, localBundle, directory, expiry, success = false, ownedMaintenance = false;
  const openLocalWorker = async () => {
    if (!localBundle) {
      localBundle = await mkdtemp(join(tmpdir(), 'scholarity-reset-local-worker-'));
      await wrangler(process.execPath, [...binary, 'deploy', '--config', configPath, '--env', 'demo', '--dry-run', '--outdir', localBundle]);
    }
    const { default: handler } = await import(pathToFileURL(join(localBundle, 'index.js')).href);
    // Use the exact reviewed isolated D1 instance for every local API request.
    // This avoids a Wrangler restart discovering a different local database.
    api = { fetch: (url, init) => handler.fetch(new Request(url, init), { ...localVars, DEMO_DB: db }) };
  };
  const report = { version: cleanupVersion, runId, mode, environment: 'demo', target: { ...expectedTarget, remote: target.remote }, phases: {}, maintenance: { acquired: false, restored: false }, result: 'failed' };
  const stamp = async (name, fn) => {
    phase = name;
    const started = new Date().toISOString();
    const value = await fn();
    report.phases[name] = { started, completed: new Date().toISOString(), result: 'passed' };
    return value;
  };
  try {
    if (target.remote) {
      const serviceConfig = await createRemoteBindingConfig(true);
      remoteConfigs.push(serviceConfig);
      apiPlatform = await getPlatformProxy({ configPath: serviceConfig.path, remoteBindings: true });
      ({ API: api } = apiPlatform.env);
    } else {
      localVars = { APP_ENV: 'demo', DEMO_AUTH_MODE: 'seeded', DEMO_OPEN_SIGNUP: 'true', DEMO_MAINTENANCE: target.apply ? 'true' : 'false', JWT_SECRET: `local-reset-${randomUUID()}-${randomUUID()}` };
      await openLocalWorker();
    }
    await stamp('schema-and-manifest-discovery', async () => {
      if (target.remote) {
        const migrations = (await db.prepare('SELECT name FROM d1_migrations ORDER BY name').all()).results.map(row => row.name);
        const required = ['0001_schema.sql', '0002_media_budget.sql', '0003_revoke_rotated_credentials.sql'];
        if (JSON.stringify(migrations) !== JSON.stringify(required)) throw new Error('The remote migration set is not the reviewed version.');
      }
      report.manifest = await discoverPlan(db);
      console.log(`Scope: ${report.manifest.scope.userIds.length} non-fixture users; no-op: ${report.manifest.noOp}.`);
    });
    const noop = report.manifest.noOp;
    if (!target.apply || noop) {
      report.result = noop ? 'noop' : 'dry-run';
      console.log(JSON.stringify(redactReport({ result: report.result, target: report.target, manifest: report.manifest }), null, 2));
      return report;
    }
    if (target.remote) {
      await stamp('maintenance-acquisition', async () => {
        report.maintenance.originalVersionId = await currentDeployment(binary);
        await waitForHealth(api, false, 30, true);
        await deployMaintenance(binary, true);
        ownedMaintenance = true;
        report.maintenance.versionId = await currentDeployment(binary);
        if (report.maintenance.versionId === report.maintenance.originalVersionId) throw new Error('Enabling maintenance did not create a new deployed version.');
        await waitForHealth(api, true);
        await maintenanceRejected(api);
        report.maintenance.acquired = true;
      });
      await pause(3000);
      await stamp('backup', async () => {
        if (configuredId !== readConfig()) throw new Error('Target configuration changed before backup.');
        await targetMetadata(binary);
        directory = await createRunDirectory(runId);
        const timeTravel = JSON.parse(await wrangler(process.execPath, [...binary, 'd1', 'time-travel', 'info', databaseName, '--json']));
        if (!isTimeTravelBookmark(timeTravel.bookmark)) throw new Error('Pre-mutation Time Travel bookmark is missing.');
        const exportPath = join(directory, `${runId}-pre-reset.sql`);
        await wrangler(process.execPath, [...binary, 'd1', 'export', databaseName, '--remote', '--output', exportPath, '--skip-confirmation']);
        report.backup = { export: await validateExport(exportPath), timeTravel: { ...timeTravel, capturedAt: new Date().toISOString(), retention: 'Restore within the shorter conservative seven-day window; actual plan retention may be longer.' } };
        // Establish and verify the real one-shot task before deletion, not
        // after it. Any failure cancels the task and preserves the export.
        expiry = await scheduleExpiry(exportPath, runId);
        report.backup.expiry = expiry;
      });
      await stamp('atomic-rollback-proof', async () => { report.rollbackProof = await proveRemoteRollback(db); });
    } else {
      await waitForHealth(api, true);
      await maintenanceRejected(api);
      report.maintenance.acquired = true;
    }
    await stamp('atomic-cleanup', async () => {
      if (target.remote && configuredId !== readConfig()) throw new Error('Database target changed immediately before mutation.');
      if (target.remote) { await targetMetadata(binary); await maintenanceRejected(api); }
      const refreshed = await discoverPlan(db);
      if (JSON.stringify(refreshed) !== JSON.stringify(report.manifest)) throw new Error('Concurrent manifest mismatch; no mutation was attempted.');
      // Unchanged snapshots and all identifying predicates are enforced again
      // inside this very same all-or-nothing D1 batch.
      const statements = buildAtomicStatements(report.manifest);
      if (!statements.length) throw new Error('The ready-to-apply manifest unexpectedly contained no work.');
      await db.batch(statements.map(({ sql, params = [] }) => db.prepare(sql).bind(...params)));
      report.atomic = { statementCount: statements.length, committed: true };
    });
    await stamp('postconditions', async () => {
      report.verification = await verifyCleanState(db, report.manifest);
      if (!report.verification.clean || !report.verification.noOp || report.verification.userCount !== 3) throw new Error('Database postconditions failed after the atomic batch.');
    });
    await stamp('maintenance-restoration', async () => {
      if (target.remote) {
        const active = await currentDeployment(binary);
        if (deploymentChanged(report.maintenance.versionId, active)) throw new Error('Another deployment changed during the reset; refusing to overwrite it.');
        await deployMaintenance(binary, false);
      } else { localVars.DEMO_MAINTENANCE = 'false'; await openLocalWorker(); }
      await waitForHealth(api, false);
      await assertWritable(api);
      report.maintenance.restored = true;
    });
    await pause(1000);
    const smokeResult = await stamp('synthetic-authentication', () => smoke(api));
    await stamp('synthetic-account-cleanup', async () => {
      const secondPlan = await discoverPlan(db);
      if (secondPlan.scope.userIds.length !== 1) throw new Error('Unexpected account(s) appeared during the smoke check; refusing to delete unrelated concurrent users.');
      await db.batch(buildAtomicStatements(secondPlan).map(({ sql, params = [] }) => db.prepare(sql).bind(...params)));
      report.final = await verifyCleanState(db, secondPlan);
      if (!report.final.clean || !report.final.noOp || report.final.userCount !== 3) throw new Error('The synthetic test account or another final invariant remains.');
    });
    report.smoke = smokeResult ?? { localWorkerLifecycle: report.maintenance };
    report.result = 'success';
    success = true;
    if (directory) report.reportPath = await writeReport(directory, 'report.json', redactReport(report));
    console.log(`Result: success. ${report.manifest.scope.userIds.length} non-fixture users removed; synthetic authentication verified: ${Boolean(smokeResult)}.`);
    if (directory) console.log(`Protected run directory: ${directory}`);
    if (report.reportPath) console.log(`Pseudonymous report: ${report.reportPath}`);
    return report;
  } catch (error) {
    report.error = { phase, message: error instanceof Error ? error.message : 'Unknown failure' };
    report.result = 'failed';
    if (error instanceof Error) Object.defineProperty(error, 'phase', { value: phase, enumerable: false });

    throw error;
  } finally {
    if (target.remote && ownedMaintenance && !report.maintenance.restored && report.maintenance.versionId) {
      try {
        if (await currentDeployment(binary) === report.maintenance.versionId) {
          await deployMaintenance(binary, false);
          await waitForHealth(api, false);
          report.maintenance.restored = true;
        } else console.error('A concurrent deployment was detected; normal access was not overwritten. Operator review is required.');
      } catch { console.error('Could not confirm maintenance restoration; operator review is required. Backup preserved.'); }
    }
    if (expiry && !success) {
      try { await cancelExpiry(expiry.taskName); report.backup.expiry = { ...expiry, scheduled: false, cancelled: true }; }
      catch { report.backup.expiry = { ...expiry, scheduled: null, cancelled: false, operatorReviewRequired: true }; console.error(`Could not cancel export expiry task ${expiry.taskName}; the backup must be preserved manually.`); }
    }
    if (directory && !success) {
      report.reportPath = await writeReport(directory, 'report-failed.json', redactReport(report)).catch(() => undefined);
      console.error(`Protected backup/report directory: ${directory}`);
    }
    if (apiPlatform) await apiPlatform.dispose();
    await platform.dispose();
    if (localBundle) await rm(localBundle, { recursive: true, force: true, maxRetries: 3 });
    await Promise.all(remoteConfigs.map(config => config.dispose()));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2)).catch(error => {
    console.error(`Account reset failed during ${error.phase ?? 'the last reported phase'}: ${error.message}`);
    console.error(usage);
    process.exitCode = 1;
  });
}

export { run, smoke, deploymentChanged };
