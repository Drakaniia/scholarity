import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { accountSql, accounts, parseTarget, resetPasswordSql, validateTarget } from './demo-seed.mjs';
import { checkPassword, hashPassword } from '../src/password.ts';

test('seed is idempotent; reset changes only the existing account and revokes its sessions', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const migrations = new URL('../migrations/', import.meta.url);
  for (const file of (await readdir(migrations)).sort()) db.exec(await readFile(new URL(file, migrations), 'utf8'));
  const original = await hashPassword(crypto.randomUUID());
  db.exec(accountSql(accounts.map(() => original)));
  const email = "someone.o'brien@example.invalid";
  db.prepare(`INSERT INTO users (email,password_hash,role_id,display_name,bio,account_status)
    SELECT ?,?,id,'Existing account','Keep this bio','suspended' FROM roles WHERE name='admin'`).run(email,original);
  const get = email => db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const before = get(email), other = get(accounts[0].email);
  db.exec(accountSql(accounts.map(() => 'ignored-on-rerun')));
  assert.deepEqual(get(other.email), other);
  for (const [i,user] of [before,before,other].entries()) db.prepare('INSERT INTO refresh_tokens (user_id,token_hash,family_id,expires_at) VALUES (?,?,?,?)').run(user.id,String(i),'family','2099');
  const password = crypto.randomUUID(), hash = await hashPassword(password);
  const sql = resetPasswordSql(before, hash);
  assert.ok(!sql.includes(password));
  db.exec(sql);
  const after = get(email);
  assert.deepEqual({...after}, {...before, password_hash: hash, session_version: before.session_version+1, updated_at: after.updated_at});
  assert.ok(await checkPassword(password,after.password_hash));
  assert.deepEqual(get(other.email), other);
  const active = id => db.prepare('SELECT COUNT(*) AS n FROM refresh_tokens WHERE user_id=? AND revoked_at IS NULL').get(id).n;
  assert.equal(active(before.id),0); assert.equal(active(other.id),1);
  // Stale snapshot and removed revocation migration both fail closed.
  db.exec(resetPasswordSql(before,original)); assert.deepEqual(get(email),after);
  db.exec('DROP TRIGGER revoke_refresh_on_credential_rotation');
  db.exec(resetPasswordSql(after,original)); assert.deepEqual(get(email),after);
  db.exec(resetPasswordSql({...after,email:'missing@example.invalid'},original)); assert.equal(get('missing@example.invalid'),undefined);
});

test('explicit target and private TTY required', () => {
  const id = crypto.randomUUID();
  const target = parseTarget(['--remote','--expect-db',id]);
  const config = { vars:{APP_ENV:'demo',DEMO_AUTH_MODE:'seeded'}, d1_databases:[{binding:'DEMO_DB',database_name:'scholarity-demo',database_id:id}] };
  assert.equal(validateTarget(config,target),id);
  assert.throws(() => validateTarget(config,{...target,expectedId:crypto.randomUUID()}));
  for (const args of [[],['--remote'],['--local','--password','test'],['--rotate-codes','--local']]) assert.throws(() => parseTarget(args));
  const script = fileURLToPath(new URL('./demo-seed.mjs',import.meta.url));
  const result = spawnSync(process.execPath,[script,'--set-password','--local'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  assert.equal(result.status,1); assert.match(result.stderr,/private interactive terminal/);
});
