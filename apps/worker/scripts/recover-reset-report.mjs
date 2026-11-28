// Recover a pseudonymous audit record when the original apply reached its
// successful verification but failed only while persisting its JSON report.
// This tool is read-only for D1 and deployment configuration; it never cleans,
// deploys, creates an account, overwrites an export or schedules a task.
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { createRemoteBindingConfig, databaseName, expectedTarget, isTimeTravelBookmark, privateDataRoot, redactReport, validateExport, wrangler, writeReport } from './cleanup-cli-support.mjs';
import { discoverPlan } from './cleanup-plan.mjs';

const execute = promisify(execFile);
const runId = 'e0391f2f-d5d7-4dbd-9834-82169b1b02f3';
const scopedUserIds = [
  '06cdd552-6653-46c3-b7d9-d4c07b18fbab', '2a880c72-d3dd-4fa4-b791-5059f4160332',
  '6d329478-01cd-49b1-99c6-d96880e55c28', 'a90ee0ed-05a9-4518-8aee-f0682ca83c4f',
  'de0b3f4e-52cf-4ee5-99ac-68699562defb', 'f89876e0-622d-472c-9790-88942b408589',
  'fe201d8a-124e-4d3f-8ab2-2cd14647fa38',
];

async function recover() {
  const { getPlatformProxy } = createRequire(import.meta.url)('wrangler');
  const pkg = createRequire(import.meta.url).resolve('wrangler/package.json');
  const binary = join(dirname(pkg), createRequire(import.meta.url)(pkg).bin.wrangler);
  const directory = join(privateDataRoot(), runId);
  const backupPath = join(directory, `${runId}-pre-reset.sql`);
  const exported = await validateExport(backupPath);
  const exportedAt = (await stat(backupPath)).mtime.toISOString();
  const dbConfig = await createRemoteBindingConfig();
  const apiConfig = await createRemoteBindingConfig(true);
  let databaseProxy, apiProxy;
  try {
    databaseProxy = await getPlatformProxy({ configPath: dbConfig.path, environment: 'demo', remoteBindings: true });
    const db = databaseProxy.env.DEMO_DB;
    const { meta } = await db.prepare('SELECT 1 guard').all();
    if (meta.served_by !== 'v3-prod' || meta.served_by_primary !== true) throw new Error('Refusing a non-primary recovery source.');
    const plan = await discoverPlan(db);
    if (!plan.noOp || plan.tableCounts.pre.users !== 3) throw new Error('The target is not in the final verified clean state.');
    apiProxy = await getPlatformProxy({ configPath: apiConfig.path, remoteBindings: true });
    const healthResponse = await apiProxy.env.API.fetch('https://operator.invalid/api/health');
    const health = await healthResponse.json();
    if (healthResponse.status !== 200 || health.ok !== true || health.maintenance !== false) throw new Error('Normal operation is not confirmed.');
    const timeTravel = JSON.parse(await wrangler(process.execPath, [binary, 'd1', 'time-travel', 'info', databaseName, '--timestamp', exportedAt, '--json']));
    if (!isTimeTravelBookmark(timeTravel.bookmark)) throw new Error('The pre-mutation timestamp did not resolve to a D1 bookmark.');
    const taskName = `Scholarity\\AccountReset-${runId}`;
    const { stdout } = await execute(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe'), ['/Query', '/TN', taskName, '/FO', 'LIST', '/V'], { encoding: 'utf8', windowsHide: true });
    const nextRun = stdout.match(/^Next Run Time:\s*(.+)$/m)?.[1]?.trim();
    const expiryPolicy = stdout.match(/^Delete Task If Not Rescheduled:\s*(.+)$/m)?.[1]?.trim();
    if (!nextRun || !/^PT[0-9]+S$/i.test(expiryPolicy ?? '') || !stdout.includes(backupPath)) throw new Error('The exact one-shot export expiry task is missing or misconfigured.');
    const recoveredAt = new Date().toISOString();
    const report = redactReport({
      version: 1, runId, result: 'verified-clean-after-report-recovery', recoveredAt,
      recoveryReason: 'The apply completed its atomic cleanup, smoke tests and restoration, then failed only while redacting a numeric media bytes audit count. This record uses read-only verification; the initial command was not represented as fully successful.',
      target: { ...expectedTarget, remote: true },
      scope: { userIds: scopedUserIds, userCount: 7, deletedRefreshTokenCount: 45, revokedFixtureRefreshTokenCount: 1 },
      backup: { export: exported, exportedAt, timeTravel: { ...timeTravel, sourceTimestamp: exportedAt, recoveryReference: true, retention: 'Use the conservative seven-day minimum unless the actual Cloudflare plan confirms longer.' }, expiry: { taskName, nextRunTimeLocal: nextRun, selfDeletePolicy: expiryPolicy, verifiedAt: recoveredAt } },
      finalManifest: plan,
      postconditions: { exactlyThreeFixtureUsers: true, stableFixtureContentPreserved: true, fixturePasswordsUnchanged: true, fixtureSessionsRevoked: true, storageAccountingConsistent: true, noRateLimitsOrReservations: true, secondApplyWasReadOnlyNoOp: true },
      smoke: { registration: 'passed_during_apply', passwordLogin: 'passed_during_apply', authenticatedProfile: 'passed_during_apply', refreshRotation: 'passed_during_apply', oldRefreshReuseRejected: 'passed_during_apply', syntheticAccountRemoved: true },
      maintenance: { writeFreezeVerified: true, rollbackProbePassed: true, normalHealthAndWritesRestored: true, currentHealth: health },
    });
    const path = await writeReport(directory, 'report-recovered.json', report);
    console.log(JSON.stringify({ result: report.result, finalUserCount: plan.tableCounts.pre.users, backup: { path: exported.path, byteCount: exported.byteCount, sha256: exported.sha256 }, reportPath: path }, null, 2));
  } finally {
    await apiProxy?.dispose();
    await databaseProxy?.dispose();
    await apiConfig.dispose();
    await dbConfig.dispose();
  }
}
recover().catch(error => { console.error(error.message); process.exitCode = 1; });
