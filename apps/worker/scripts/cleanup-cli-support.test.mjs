import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseCleanupArgs, redactReport, validateCleanupConfig, expectedTarget, isTimeTravelBookmark, validateOwnerAcl } from './cleanup-cli-support.mjs';
import { selectCurrentDeployment } from './cleanup-nonseed-users.mjs';

const validConfig = () => ({ vars: { APP_ENV: 'demo', DEMO_AUTH_MODE: 'seeded', DEMO_OPEN_SIGNUP: 'true', DEMO_MAINTENANCE: 'false' }, d1_databases: [{ binding: 'DEMO_DB', database_name: 'scholarity-demo', database_id: expectedTarget.uuid }] });

test('live deployment selection uses the newest 100% deployment, not oldest history', () => {
  const deployment = (version_id, created_on, percentage = 100) => ({ versions: [{ version_id, percentage }], created_on });
  assert.equal(selectCurrentDeployment([deployment('old', '2026-01-01'), deployment('new', '2026-02-01')]), 'new');
  assert.throws(() => selectCurrentDeployment([deployment('partial', '2026-02-01', 50)]));
});

test('noninteractive flags default to dry-run and reject conflicting or redirected targets', () => {
  assert.deepEqual(parseCleanupArgs(['--local'], {}), { remote: false, apply: false, localStore: undefined, expectedId: undefined });
  assert.equal(parseCleanupArgs(['--remote', '--apply'], {}).apply, true);
  for (const args of [[], ['--local', '--remote'], ['--local', '--apply', '--dry-run'], ['--local', '--apply', '--apply'], ['--local', '--unknown'], ['--local', '--expect-db', expectedTarget.uuid], ['--remote', '--local-store', 'C:\\temp'], ['--remote', '--expect-db', crypto.randomUUID()], ['--local', '--local-store', 'relative/path']]) {
    assert.throws(() => parseCleanupArgs(args, {}), undefined, args.join(' '));
  }
});

test('CI requires both specific target and specific apply controls', () => {
  assert.throws(() => parseCleanupArgs(['--remote'], { CI: 'true' }));
  assert.throws(() => parseCleanupArgs(['--remote', '--apply'], { CI: 'true', SCHOLARITY_RESET_TARGET: expectedTarget.uuid }));
  assert.equal(parseCleanupArgs(['--remote', '--apply'], { CI: 'true', SCHOLARITY_RESET_TARGET: expectedTarget.uuid, SCHOLARITY_RESET_APPLY: 'nonseed-v1' }).apply, true);
});

test('reviewed config is required and a second allow-list blocks redirection', () => {
  assert.equal(validateCleanupConfig(validConfig(), { remote: true }), expectedTarget.uuid);
  for (const change of [
    config => { config.d1_databases[0].database_id = crypto.randomUUID(); },
    config => { config.d1_databases[0].database_name = 'other'; },
    config => { config.d1_databases[0].preview_database_id = crypto.randomUUID(); },
    config => { config.d1_databases.push(config.d1_databases[0]); },
    config => { config.vars.DEMO_CREDENTIALS = 'random-token'; },
    config => { config.vars.DEMO_MAINTENANCE = 'true'; },
    config => { config.vars.DEMO_AUTH_MODE = 'other'; },
  ]) {
    const config = validConfig(); change(config);
    assert.throws(() => validateCleanupConfig(config, { remote: true }));
  }
});

test('D1 Time Travel bookmark and Windows owner ACL formats are validated precisely', () => {
  assert.equal(isTimeTravelBookmark('00000029-00000000-00005131-92b3505f630c0855b5eda83d3d1e5770'), true);
  assert.equal(isTimeTravelBookmark(crypto.randomUUID()), false);
  const identity = '"DODON\\\\DEPED","S-1-5-21-1-2-3-1001"';
  assert.equal(validateOwnerAcl('C:\\private DODON\\\\DEPED:(OI)(CI)(F)\r\nSuccessfully processed 1 files;\r\n', identity), true);
  assert.equal(validateOwnerAcl('C:\\private OTHER\\\\USER:(OI)(CI)(F)\r\n', identity), false);
  assert.equal(validateOwnerAcl('C:\\private DODON\\\\DEPED:(OI)(CI)(F)\r\nBUILTIN\\\\Users:(OI)(CI)(RX)\r\n', identity), false);
});

test('reports reject secrets, email-like values and content bodies while preserving audit metadata', () => {
  const target = { uuid: crypto.randomUUID() };
  const report = { target, digest: createHash('sha256').update('proof').digest('hex'), backup: { byteCount: 9876 }, scope: { userIds: [crypto.randomUUID()] } };
  assert.deepEqual(redactReport(report), report);
  for (const value of [{ email: 'nobody@example.invalid' }, { password_hash: 'secret' }, { accessToken: 'secret' }, { refreshToken: 'secret' }, { token_hash: 'secret' }, { body: 'private content' }, { bytes: [1, 2] }, { JWT_SECRET: 'private' }, { text: 'contact nobody@example.invalid' }]) {
    assert.throws(() => redactReport(value));
  }
});
