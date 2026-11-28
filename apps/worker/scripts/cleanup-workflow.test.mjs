import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { accountSql, accounts } from './demo-seed.mjs';


const execute = promisify(execFile);
const configPath = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));
const script = fileURLToPath(new URL('./cleanup-nonseed-users.mjs', import.meta.url));
const tables = ['roles','media_files','users','auth_tokens','organizations','organization_members','verification_requests','refresh_tokens','rate_limits','fcm_tokens','announcements','campus_locations','events','university_information','posts','post_reactions','comments','debates','debate_replies','debate_reply_upvotes','reports','moderation_logs','notifications','media_blobs','media_storage','upload_headroom'];

async function snapshot(db) {
  const out = {};
  for (const table of tables) {
    const fields = table === 'media_blobs' ? 'media_id,hex(bytes) bytes' : '*';
    out[table] = (await db.prepare(`SELECT ${fields} FROM ${table}`).all()).results
      .map(row => ({...row})).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return out;
}

test('unattended local CLI: real API graph, atomic apply, preservation, smoke cleanup and write-free no-op', { timeout: 180_000 }, async t => {
  const persist = await mkdtemp(join(tmpdir(), 'scholarity-reset-cli-'));
  const { getPlatformProxy, unstable_startWorker, unstable_convertConfigBindingsToStartWorkerBindings } = await import('wrangler');
  let proxy, worker;
  t.after(async () => {
    await worker?.dispose();
    await proxy?.dispose();
    await rm(persist, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  proxy = await getPlatformProxy({ configPath, environment: 'demo', remoteBindings: false, envFiles: [], persist: { path: join(persist, 'v3') } });
  let db = proxy.env.DEMO_DB;
  const sqlite = new DatabaseSync(':memory:');
  for (const file of (await readdir(new URL('../migrations/', import.meta.url))).sort()) sqlite.exec(await readFile(new URL(file, new URL('../migrations/', import.meta.url)), 'utf8'));
  const schema = sqlite.prepare('SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid').all();
  sqlite.close();
  await db.batch(schema.map(({sql}) => db.prepare(sql)));
  await db.batch([db.prepare("INSERT INTO roles(name) VALUES ('student'),('alumni'),('org_rep'),('admin')"),db.prepare('INSERT INTO media_storage(id) VALUES (1)'),db.prepare('INSERT INTO upload_headroom(id) VALUES (1)')]);
  const password = 'synthetic-local-fixture-password-only';
  await db.prepare(accountSql(accounts.map(() => password))).run();
  await db.batch((await readFile(new URL('./fixtures/demo-content.sql', import.meta.url),'utf8')).replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
  const hashes = Object.fromEntries(accounts.map(a=>[a.id, `synthetic-preserved-hash-${a.id}`]));
  for (const [id,hash] of Object.entries(hashes)) await db.prepare('UPDATE users SET password_hash=? WHERE id=?').bind(hash,id).run();
  await db.prepare("UPDATE posts SET body='Current retained fixture edit',updated_at='2026-05-06T07:08:09.000Z' WHERE id='de06ccbd-5201-417d-8a29-c7963eae1060'").run();
  const vars = {APP_ENV:'demo',DEMO_AUTH_MODE:'seeded',DEMO_OPEN_SIGNUP:'true',DEMO_MAINTENANCE:'false',JWT_SECRET:'local-reset-flow-only-secret-do-not-deploy'};
  worker = await unstable_startWorker({config:configPath,env:'demo',bindings:unstable_convertConfigBindingsToStartWorkerBindings({vars}),dev:{persist:persist,ip:'127.0.0.1',port:0}});
  const origin = await worker.url;
  const register = async name => {
    const response = await fetch(new URL('/api/auth/register',origin),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:`${name}-${crypto.randomUUID()}@example.invalid`,password:'synthetic-nonfixture-password',displayName:`Synthetic ${name}`,consent:true})});
    assert.equal(response.status,201);
    return response.json();
  };
  const first = await register('one');
  await register('two');
  const posted = await fetch(new URL('/api/posts',origin),{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${first.accessToken}`},body:JSON.stringify({body:'Synthetic graph via real API',category:'academics'})});
  assert.equal(posted.status,201);
  const login = await fetch(new URL('/api/auth/login',origin),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:first.user.email,password:'synthetic-nonfixture-password'})});
  assert.equal(login.status,200);
  await worker.dispose(); worker = undefined;
  await proxy.dispose(); proxy = undefined; db = undefined;
  const reopen = async () => {
    if (!proxy) {
      proxy = await getPlatformProxy({ configPath, environment: 'demo', remoteBindings: false, envFiles: [], persist: { path: join(persist, 'v3') } });
      db = proxy.env.DEMO_DB;
    }
  };
  let result;
  try { result = await execute(process.execPath,[script,'--local','--apply','--local-store',join(persist,'v3')],{windowsHide:true,maxBuffer:4*1024*1024,env:{...process.env,CI:''},timeout:120_000}); }
  catch (error) {
    await reopen();
    const { results } = await db.prepare("SELECT type,name FROM sqlite_master WHERE type IN ('table','trigger') ORDER BY type,name").all();
    console.error(JSON.stringify({localObjects:results,counts:{users:(await db.prepare('SELECT count(*) n FROM users').first()).n,roles:(await db.prepare('SELECT count(*) n FROM roles').first()).n}}));
    throw error;
  }
  assert.match(result.stdout,/Result: success/);
  assert.match(result.stdout,/non-fixture users removed/);
  assert.doesNotMatch(result.stdout,/example\.invalid|synthetic-nonfixture-password|accessToken|refreshToken"/);
  await reopen();
  const checked = await db.prepare("SELECT COUNT(*) n FROM users").first();
  assert.equal(checked.n,3);
  for (const table of ['auth_tokens','refresh_tokens','fcm_tokens','rate_limits']) assert.equal((await db.prepare(`SELECT COUNT(*) n FROM ${table}`).first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM posts WHERE body=?').bind('Synthetic graph via real API').first()).n,0);
  const preservedPost = await db.prepare('SELECT body,updated_at FROM posts WHERE id=?').bind('de06ccbd-5201-417d-8a29-c7963eae1060').first();
  assert.deepEqual(preservedPost,{body:'Current retained fixture edit',updated_at:'2026-05-06T07:08:09.000Z'});
  for (const account of accounts) assert.equal((await db.prepare('SELECT password_hash hash FROM users WHERE id=?').bind(account.id).first()).hash,hashes[account.id]);
  assert.equal((await db.prepare('SELECT reserved_bytes FROM upload_headroom WHERE id=1').first()).reserved_bytes,0);
  assert.equal((await db.prepare('SELECT used_bytes FROM media_storage WHERE id=1').first()).used_bytes,(await db.prepare('SELECT COALESCE(SUM(length(bytes)),0) n FROM media_blobs').first()).n);
  const beforeNoop = await snapshot(db);
  const noop = await execute(process.execPath,[script,'--local','--apply','--local-store',join(persist,'v3')],{windowsHide:true,maxBuffer:4*1024*1024,env:{...process.env,CI:''},timeout:120_000});
  assert.match(noop.stdout,/"result": "noop"/);
  assert.doesNotMatch(noop.stdout,/Protected run directory/);
  assert.deepEqual(await snapshot(db),beforeNoop,'no-op creates no backup and changes no rows, hashes or session versions');
});
