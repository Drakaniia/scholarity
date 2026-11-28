import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createRunDirectory, validateExport, scheduleExpiry, cancelExpiry } from './cleanup-cli-support.mjs';
import { FIXTURE_ACCOUNTS } from './cleanup-plan.mjs';

test('protected synthetic export and verified one-shot expiry lifecycle', { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
  const runId = crypto.randomUUID();
  const directory = await createRunDirectory(runId);
  let taskName;
  t.after(async () => {
    if (taskName) await cancelExpiry(taskName);
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });
  const path = join(directory, 'synthetic-export.sql');
  const inserts = FIXTURE_ACCOUNTS.map(({ id }) => `INSERT INTO users(id) VALUES('${id}');`).join('\n');
  const syntheticSchema = `-- Synthetic full-export rehearsal only.\n${'-- Synthetic table definition padding.\n'.repeat(40)}`;
  await writeFile(path, `${syntheticSchema}CREATE TABLE users(id TEXT PRIMARY KEY,password_hash TEXT);\n${inserts}\n`);
  const validated = await validateExport(path);
  assert.equal(validated.path, path);
  assert.ok(validated.byteCount > 100);
  assert.match(validated.sha256, /^[a-f0-9]{64}$/);
  const scheduled = await scheduleExpiry(path, runId);
  taskName = scheduled.taskName;
  assert.equal(scheduled.scheduled, true);
  assert.ok(Date.parse(scheduled.expiry) > Date.now() + 23 * 60 * 60 * 1000);
  await cancelExpiry(taskName);
  taskName = undefined;
});
