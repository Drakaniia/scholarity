import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accounts, accountSql } from './demo-seed.mjs';
import {
  buildAtomicStatements, discoverPlan, verifyCleanState,
  FIXTURE_CONTENT_IDS, FIXTURE_ACCOUNTS,
} from './cleanup-plan.mjs';

const A = '10000000-0000-4000-8000-000000000001';
const B = '10000000-0000-4000-8000-000000000002';
const C = '10000000-0000-4000-8000-000000000003';
const id = (prefix, n) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = n => id('20000000', n), R = n => id('30000000', n), M = n => id('40000000', n);
const O = n => id('50000000', n), N = n => id('60000000', n), L = n => id('70000000', n);
const V = n => id('80000000', n), T = n => id('90000000', n);
const [organizer, studentOne, studentTwo] = accounts.map(account => account.id);
const TABLES = [
  'roles', 'media_files', 'users', 'auth_tokens', 'organizations', 'organization_members',
  'verification_requests', 'refresh_tokens', 'rate_limits', 'fcm_tokens', 'announcements',
  'campus_locations', 'events', 'university_information', 'posts', 'post_reactions',
  'comments', 'debates', 'debate_replies', 'debate_reply_upvotes', 'reports',
  'moderation_logs', 'notifications', 'media_blobs', 'media_storage', 'upload_headroom',
];

async function seeded() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  const migrations = new URL('../migrations/', import.meta.url);
  for (const file of (await readdir(migrations)).sort()) sqlite.exec(await readFile(new URL(file, migrations), 'utf8'));
  const insert = sqlite.prepare(`INSERT INTO users
    (id,email,password_hash,role_id,display_name,bio,college,verification_status,email_verified_at,privacy_consent_at,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,'pending',NULL,'2025-01-01T00:00:00.000Z','2025-01-01T00:00:00.000Z','2025-02-03T04:05:06.000Z')`);
  for (const account of accounts) {
    const role = sqlite.prepare('SELECT id FROM roles WHERE name=?').get(account.role);
    insert.run(account.id, account.email, `synthetic-password-hash:${account.id}`, role.id, account.name, 'Current edited profile', 'Fixture College');
  }
  sqlite.exec(await readFile(new URL('./fixtures/demo-content.sql', import.meta.url), 'utf8'));
  // Reference timestamps are mutable live data, not values a cleanup may reset.
  sqlite.prepare('UPDATE university_information SET content=?,updated_at=? WHERE id=?')
    .run('Current edited public information', '2026-01-02T03:04:05.000Z', FIXTURE_CONTENT_IDS.universityInformation[0]);
  return new D1Like(sqlite);
}

class D1Like {
  constructor(sqlite) { this.sqlite = sqlite; this.batches = 0; }
  prepare(sql) {
    const db = this.sqlite;
    return {
      bind: (...params) => ({
        all: async () => ({ results: db.prepare(sql).all(...params).map(row => ({ ...row })) }),
        first: async () => db.prepare(sql).get(...params) ?? null,
      }),
    };
  }
  async batch(statements) {
    this.batches += 1;
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const results = [];
      for (const [index, { sql, params = [] }] of statements.entries()) {
        try {
          const stmt = this.sqlite.prepare(sql);
          results.push({ results: sql.trim().toUpperCase().startsWith('SELECT') ? stmt.all(...params) : [], meta: { changes: stmt.run(...params).changes } });
        } catch (error) {
          const previous = index ? statements[index - 1] : null;
          const diagnosticParams = sql.includes('changes()') ? ` expected ${params.join(',')}; previous ${previous?.sql} (${JSON.stringify(results.at(-1)?.meta)})` : '';
          error.message += ` [statement ${index}/${statements.length}: ${sql.slice(0, 180)}${diagnosticParams}]`;
          throw error;
        }
      }
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  run(sql, ...params) { return this.sqlite.prepare(sql).run(...params); }
  all(sql, ...params) { return this.sqlite.prepare(sql).all(...params); }
  one(sql, ...params) { return this.sqlite.prepare(sql).get(...params); }
  exec(sql) { this.sqlite.exec(sql); }
  close() { this.sqlite.close(); }
}

async function apply(db, plan = discoverPlan(db)) {
  plan = await plan;
  const statements = buildAtomicStatements(plan);
  if (statements.length) await db.batch(statements);
  return { plan, statements };
}

function plainRows(db, table) {
  const blob = table === 'media_blobs' ? 'media_id,hex(bytes) AS bytes' : '*';
  return db.all(`SELECT ${blob} FROM ${table}`).map(row => Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))));
}

test('canonical accounts and fresh fixture state are a real read-only no-op', async t => {
  const db = await seeded(); t.after(() => db.close());
  assert.deepEqual(FIXTURE_ACCOUNTS, accounts.map(({ id, role }) => ({ id, role })));
  const before = Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)]));
  const plan = await discoverPlan(db);
  assert.equal(plan.work, false); assert.equal(plan.noOp, true);
  assert.deepEqual(buildAtomicStatements(plan), []);
  const result = await apply(db, plan);
  assert.equal(db.batches, 0, 'no backup/mutation batch is needed for a clean state');
  const verified = await verifyCleanState(db, result.plan);
  assert.equal(verified.clean, true); assert.equal(verified.noOp, true);
  assert.deepEqual(Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)])), before);
});

async function addMedia(db, mediaId, uploader, bytes, purpose = 'image') {
  db.run(`INSERT INTO media_files(id,uploader_id,purpose,mime_type,size_bytes,visibility) VALUES(?, ?, ?, ?, ?, ?)`,
    mediaId, uploader, purpose, purpose === 'verification' ? 'application/pdf' : 'image/png', bytes, purpose === 'verification' ? 'protected' : 'public');
  db.run('INSERT INTO media_blobs(media_id,bytes) VALUES(?,?)', mediaId, Buffer.alloc(bytes, bytes));
}
function addOrganization(db, organizationId, name) {
  db.run('INSERT INTO organizations(id,name,description) VALUES(?,?,?)', organizationId, name, 'Synthetic organization');
}
function addUser(db, userId, role = 'student', status = 'active', password = 'scrypt:synthetic') {
  db.run(`INSERT INTO users(id,email,password_hash,role_id,display_name,bio,account_status,verification_status,privacy_consent_at,created_at,updated_at)
    SELECT ?,?,?,role_id,?,?,?, 'pending','2025-01-01T00:00:00.000Z','2025-01-01T00:00:00.000Z','2025-01-02T00:00:00.000Z' FROM users WHERE id=?`,
    userId, `private-${userId}@example.invalid`, password, `Private ${userId}`, `body-${userId}`, status, studentOne);
  if (role !== 'student') db.run('UPDATE users SET role_id=(SELECT id FROM roles WHERE name=?) WHERE id=?', role, userId);
}
function addUsersAndContent(db) {
  addUser(db, A); addUser(db, B, 'org_rep', 'suspended', 'demo-token-v1:legacy'); addUser(db, C, 'alumni');
  const [deletedPost, deletedAnnouncement, deletedEvent, deletedDebate] = [P(1), P(2), P(3), P(4)];
  db.run('INSERT INTO posts(id,author_id,title,body,category) VALUES(?,?,?,?,?)', deletedPost, A, 'Private deleted post title', 'body-private-deleted-post', 'academics');
  db.run('INSERT INTO announcements(id,author_id,title,body,category) VALUES(?,?,?,?,?)', deletedAnnouncement, C, 'Private deleted announcement', 'private-body', 'academic');
  db.run('INSERT INTO events(id,author_id,title,description,category,starts_at,ends_at) VALUES(?,?,?,?,?,?,?)', deletedEvent, A, 'Private deleted event', 'private-body', 'academic', '2030-01-01', '2030-01-02');
  db.run('INSERT INTO debates(id,creator_id,topic,description,category) VALUES(?,?,?,?,?)', deletedDebate, A, 'Private deleted debate', 'private-body', 'academics');

  addMedia(db, M(1), A, 5); // solely attached to a deleted post
  db.run('UPDATE posts SET media_id=? WHERE id=?', M(1), deletedPost);
  addMedia(db, M(2), C, 3, 'verification');
  db.run('INSERT INTO verification_requests(id,user_id,requested_role_id,document_media_id) SELECT ?,?,id,? FROM roles WHERE name=?', V(1), A, M(2), 'alumni');
  addMedia(db, M(3), B, 7); // shared with stable fixture content: blob must survive
  db.run("UPDATE posts SET media_id=?,body='Current edited fixture post body',updated_at='2026-03-04T05:06:07.000Z' WHERE id=?", M(3), FIXTURE_CONTENT_IDS.post);
  addMedia(db, M(4), null, 4); // genuinely orphaned old partial deletion
  addMedia(db, M(5), organizer, 2);
  db.run('UPDATE users SET avatar_media_id=? WHERE id=?', M(5), studentOne);
  addMedia(db, M(6), B, 6, 'verification'); // surviving fixture request: retained despite uploader deletion

  addOrganization(db, O(1), 'Disposable empty org'); addOrganization(db, O(2), 'Retained fixture membership org'); addOrganization(db, O(3), 'Retained fixture event org');
  db.run('INSERT INTO organization_members(id,organization_id,user_id) VALUES(?,?,?)', R(1), O(1), B);
  db.run('INSERT INTO organization_members(id,organization_id,user_id) VALUES(?,?,?)', R(2), O(2), studentTwo);
  db.run('UPDATE events SET organization_id=?,description=?,updated_at=? WHERE id=?', O(3), 'Current edited stable fixture event', '2026-04-05T06:07:08.000Z', FIXTURE_CONTENT_IDS.events[0]);
  db.run('INSERT INTO organization_members(id,organization_id,user_id) VALUES(?,?,?)', R(3), O(2), A);
  db.run('INSERT INTO verification_requests(id,user_id,requested_role_id,organization_id,document_media_id,reviewed_by,reviewed_at) SELECT ?,?,id,?,?,?,? FROM roles WHERE name=?',
    V(2), studentTwo, O(2), M(6), B, '2026-02-01', 'org_rep');

  // Cross-linked comments, including a fixture descendant of a deleted parent.
  db.run('INSERT INTO comments(id,post_id,author_id,body) VALUES(?,?,?,?)', P(10), FIXTURE_CONTENT_IDS.post, B, 'deleted-cross-comment');
  db.run('INSERT INTO comments(id,post_id,author_id,parent_comment_id,body) VALUES(?,?,?,?,?)', P(11), FIXTURE_CONTENT_IDS.post, studentOne, P(10), 'fixture-descendant-of-deleted-parent');
  db.run('INSERT INTO comments(id,post_id,author_id,body) VALUES(?,?,?,?)', P(12), FIXTURE_CONTENT_IDS.post, studentOne, 'current-fixture-comment-to-preserve');
  db.run('INSERT INTO comments(id,post_id,author_id,body) VALUES(?,?,?,?)', P(13), deletedPost, studentOne, 'fixture-comment-on-deleted-post');
  db.run('INSERT INTO post_reactions(post_id,user_id) VALUES(?,?)', FIXTURE_CONTENT_IDS.post, B);
  db.run('INSERT INTO post_reactions(post_id,user_id) VALUES(?,?)', deletedPost, studentOne);
  db.run('INSERT INTO post_reactions(post_id,user_id) VALUES(?,?)', FIXTURE_CONTENT_IDS.post, studentOne);

  // Debate activity on both retained and deleted parents, including upvote accounting.
  db.run('INSERT INTO debate_replies(id,debate_id,author_id,stance,body,upvote_count) VALUES(?,?,?,?,?,?)', P(20), FIXTURE_CONTENT_IDS.debate, studentOne, 'pro', 'current-fixture-reply', 2);
  db.run('INSERT INTO debate_reply_upvotes(reply_id,user_id) VALUES(?,?)', P(20), B);
  db.run('INSERT INTO debate_reply_upvotes(reply_id,user_id) VALUES(?,?)', P(20), studentTwo);
  db.run('INSERT INTO debate_replies(id,debate_id,author_id,stance,body) VALUES(?,?,?,?,?)', P(21), FIXTURE_CONTENT_IDS.debate, B, 'con', 'deleted-reply');
  db.run('INSERT INTO debate_replies(id,debate_id,author_id,parent_reply_id,stance,body) VALUES(?,?,?,?,?,?)', P(22), FIXTURE_CONTENT_IDS.debate, studentTwo, P(21), 'neutral', 'descendant-of-deleted-parent');
  db.run('INSERT INTO debate_replies(id,debate_id,author_id,stance,body) VALUES(?,?,?,?,?)', P(23), deletedDebate, studentTwo, 'pro', 'fixture-reply-on-deleted-debate');
  db.run('INSERT INTO debate_reply_upvotes(reply_id,user_id) VALUES(?,?)', P(20), A);

  // One retained fixture report only has a deleted reviewer; targeted/reporter-side rows go.
  db.run('INSERT INTO reports(id,reporter_id,target_type,target_id,reason,reviewed_by,reviewed_at) VALUES(?,?,?,?,?,?,?)', R(10), studentOne, 'post', FIXTURE_CONTENT_IDS.post, 'keep-history', B, '2026-02-01');
  db.run('INSERT INTO reports(id,reporter_id,target_type,target_id,reason) VALUES(?,?,?,?,?)', R(11), B, 'post', FIXTURE_CONTENT_IDS.post, 'delete-reporter');
  db.run('INSERT INTO reports(id,reporter_id,target_type,target_id,reason) VALUES(?,?,?,?,?)', R(12), studentOne, 'post', deletedPost, 'delete-target');
  db.run('INSERT INTO reports(id,reporter_id,target_type,target_id,reason) VALUES(?,?,?,?,?)', R(13), studentOne, 'comment', P(99), 'delete-stale-target');

  const log = (logId, moderator, targetType, targetId, metadata) => db.run('INSERT INTO moderation_logs(id,moderator_id,action_type,target_type,target_id,reason,metadata) VALUES(?,?,?,?,?,?,?)', logId, moderator, 'synthetic_action', targetType, targetId, 'private-reason-not-in-report', JSON.stringify(metadata));
  log(L(1), organizer, 'comment', P(10), {});
  log(L(2), organizer, 'user', studentOne, { userId: A });
  log(L(3), B, 'announcement', FIXTURE_CONTENT_IDS.announcement, { status: 'published' });
  log(L(4), organizer, 'user', studentTwo, { status: 'active' });
  log(L(5), organizer, 'verification_request', V(1), { userId: A });
  log(L(6), organizer, 'post', FIXTURE_CONTENT_IDS.post, { subjectUserId: B, reportId: R(10) });

  const notice = (noticeId, userId, refType, refId) => db.run('INSERT INTO notifications(id,user_id,type,title,body,reference_type,reference_id) VALUES(?,?,?,?,?,?,?)', noticeId, userId, 'synthetic', 'private-notification-title', 'private-notification-body', refType, refId);
  notice(N(1), B, null, null); notice(N(2), studentOne, 'post', deletedPost); notice(N(3), studentOne, 'post', FIXTURE_CONTENT_IDS.post); notice(N(4), studentTwo, null, null);

  for (const [n, uid] of [[1, B], [2, organizer], [3, studentOne]]) {
    db.run('INSERT INTO auth_tokens(id,user_id,purpose,token_hash,expires_at) VALUES(?,?,?,?,?)', T(n), uid, 'email_verify', `private-auth-token-${n}`, '2030-01-01');
    db.run('INSERT INTO refresh_tokens(id,user_id,token_hash,family_id,expires_at) VALUES(?,?,?,?,?)', T(10 + n), uid, `private-refresh-token-${n}`, `family-${n}`, '2030-01-01');
    db.run('INSERT INTO fcm_tokens(id,user_id,token,platform) VALUES(?,?,?,?)', T(20 + n), uid, `private-device-token-${n}`, 'android');
  }
  db.run("INSERT INTO rate_limits(bucket,count,expires_at) VALUES('synthetic-auth-bucket',7,'2030-01-01')");
  db.run("UPDATE upload_headroom SET observed_size=123,reserved_bytes=45,measured_at='2026-01-01' WHERE id=1");
}

function assertRedacted(plan, db) {
  const text = JSON.stringify(plan);
  for (const value of [
    ...accounts.map(a => a.email), 'example.invalid', 'private-auth-token', 'private-refresh-token',
    'private-device-token', 'synthetic-password-hash', 'private-body', 'private-notification-body',
    'Current edited fixture post body', 'private-reason-not-in-report',
  ]) assert.equal(text.includes(value), false, `manifest leaked ${value}`);
  const hash = db.one('SELECT password_hash FROM users WHERE id=?', A)?.password_hash;
  if (hash) assert.equal(text.includes(hash), false);
}

test('atomic cleanup deletes the complete non-fixture graph and preserves shared fixture state', async t => {
  const db = await seeded(); t.after(() => db.close()); addUsersAndContent(db);
  const beforeFixtures = Object.fromEntries(accounts.map(a => [a.id, db.one('SELECT * FROM users WHERE id=?', a.id)]));
  const beforeStable = {
    post: db.one('SELECT * FROM posts WHERE id=?', FIXTURE_CONTENT_IDS.post),
    announcement: db.one('SELECT * FROM announcements WHERE id=?', FIXTURE_CONTENT_IDS.announcement),
    events: db.all('SELECT * FROM events WHERE id IN (?,?) ORDER BY id', ...FIXTURE_CONTENT_IDS.events),
    information: db.all('SELECT * FROM university_information ORDER BY id'),
    locations: db.all('SELECT * FROM campus_locations ORDER BY id'),
  };
  const initialBytes = db.one('SELECT used_bytes FROM media_storage WHERE id=1').used_bytes;
  assert.equal(initialBytes, 27);
  const plan = await discoverPlan(db);
  assert.equal(plan.scope.userIds.length, 3);
  assert.equal(plan.tableCounts.pre.users, 6);
  assert.equal(plan.tableCounts.expectedPost.users, 3);
  assert.equal(plan.tableCounts.pre.media_blobs, 6);
  assert.equal(plan.tableCounts.expectedPost.media_blobs, 3);
  assert.equal(plan.tableCounts.expectedPost.rate_limits, 0);
  assert.equal(plan.media.deletedBytes, 12); // deleted post + deleted request + orphan blobs
  assert.equal(plan.media.expectedBytes, 15);
  assert.ok(plan.media.retainIds.includes(M(3)) && plan.media.retainIds.includes(M(6)), 'shared media survives');
  assert.ok(plan.media.orphanDeleteIds.includes(M(4)));
  assert.equal(plan.derivedChanges.recountReplyIds.includes(P(20)), true);
  assertRedacted(plan, db);
  const { statements } = await apply(db, plan);
  assert.ok(statements.every(({ sql }) => !/PRAGMA|CREATE\s+TEMP|WITH\s+[\s\S]+\s+DELETE/i.test(sql)));
  assert.ok(statements.every(({ params = [] }) => params.length <= 100));

  assert.equal(db.one('SELECT count(*) n FROM users').n, 3);
  assert.deepEqual(db.all('SELECT id FROM users ORDER BY id').map(r => r.id), accounts.map(a => a.id).sort());
  for (const [table, column, values] of [
    ['posts', 'author_id', [A]], ['announcements', 'author_id', [C]], ['events', 'author_id', [A]], ['debates', 'creator_id', [A]],
    ['verification_requests', 'user_id', [A]], ['organization_members', 'user_id', [A, B, C]],
  ]) assert.equal(db.one(`SELECT count(*) n FROM ${table} WHERE ${column} IN (${values.map(() => '?').join(',')})`, ...values).n, 0);
  assert.equal(db.one('SELECT count(*) n FROM comments').n, 1);
  assert.equal(db.one('SELECT id FROM comments').id, P(12));
  assert.equal(db.one('SELECT count(*) n FROM debate_replies').n, 1);
  assert.equal(db.one('SELECT count(*) n FROM debate_replies WHERE id=?', P(20)).n, 1);
  assert.equal(db.one('SELECT upvote_count FROM debate_replies WHERE id=?', P(20)).upvote_count, 1, 'only surviving fixture upvote remains');
  assert.equal(db.one('SELECT count(*) n FROM post_reactions').n, 1);
  assert.equal(db.one('SELECT count(*) n FROM debate_reply_upvotes').n, 1);
  assert.deepEqual(db.all('SELECT id FROM reports').map(r => r.id), [R(10)]);
  assert.equal(db.one('SELECT reviewed_by FROM reports WHERE id=?', R(10)).reviewed_by, null);
  assert.equal(db.one('SELECT reviewed_at FROM reports WHERE id=?', R(10)).reviewed_at, '2026-02-01');
  assert.deepEqual(db.all('SELECT id FROM moderation_logs').map(r => r.id), [L(4)]);
  assert.deepEqual(db.all('SELECT id FROM notifications ORDER BY id').map(r => r.id), [N(3), N(4)]);
  assert.equal(db.one('SELECT reviewed_by FROM verification_requests WHERE id=?', V(2)).reviewed_by, null);
  assert.deepEqual(db.all('SELECT id FROM organizations ORDER BY id').map(r => r.id), [FIXTURE_CONTENT_IDS.organization, O(2), O(3)].sort());
  assert.equal(db.one('SELECT count(*) n FROM organization_members').n, 1);

  for (const mediaId of [M(1), M(2), M(4)]) {
    assert.equal(db.one('SELECT count(*) n FROM media_files WHERE id=?', mediaId).n, 0);
    assert.equal(db.one('SELECT count(*) n FROM media_blobs WHERE media_id=?', mediaId).n, 0);
  }
  for (const mediaId of [M(3), M(5), M(6)]) {
    assert.equal(db.one('SELECT length(bytes) n FROM media_blobs WHERE media_id=?', mediaId).n, db.one('SELECT size_bytes n FROM media_files WHERE id=?', mediaId).n);
  }
  assert.equal(db.one('SELECT uploader_id FROM media_files WHERE id=?', M(3)).uploader_id, null);
  assert.equal(db.one('SELECT used_bytes FROM media_storage WHERE id=1').used_bytes, 15);
  assert.equal(db.one('SELECT coalesce(sum(length(bytes)),0) n FROM media_blobs').n, 15);
  assert.equal(db.one('SELECT count(*) n FROM rate_limits').n, 0);
  assert.deepEqual({ ...db.one('SELECT * FROM upload_headroom') }, { id: 1, observed_size: 0, reserved_bytes: 0, measured_at: null });
  for (const table of ['auth_tokens', 'refresh_tokens', 'fcm_tokens']) assert.equal(db.one(`SELECT count(*) n FROM ${table}`).n, 0);

  for (const account of accounts) {
    const after = db.one('SELECT * FROM users WHERE id=?', account.id), before = beforeFixtures[account.id];
    assert.equal(after.session_version, before.session_version + 1);
    const { session_version: ignored, ...postProfile } = after, { session_version: oldVersion, ...preProfile } = before;
    assert.deepEqual(postProfile, preProfile, 'fixture profile/hash/timestamps are byte-preserved');
  }
  assert.deepEqual(db.one('SELECT * FROM posts WHERE id=?', FIXTURE_CONTENT_IDS.post), beforeStable.post);
  assert.deepEqual(db.one('SELECT * FROM announcements WHERE id=?', FIXTURE_CONTENT_IDS.announcement), beforeStable.announcement);
  assert.deepEqual(db.all('SELECT * FROM events ORDER BY id'), beforeStable.events);
  assert.deepEqual(db.all('SELECT * FROM university_information ORDER BY id'), beforeStable.information);
  assert.deepEqual(db.all('SELECT * FROM campus_locations ORDER BY id'), beforeStable.locations);
  const result = await verifyCleanState(db, plan);
  assert.equal(result.clean, true, result.failures.join(','));
  assert.equal(result.noOp, true);

  // A second apply does not rotate versions, timestamps, storage, or anything else.
  const cleanBefore = Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)]));
  const rerun = await discoverPlan(db);
  assert.equal(rerun.noOp, true); assert.deepEqual(buildAtomicStatements(rerun), []);
  assert.equal(db.batches, 1, 'exactly one apply batch across both runs');
  assert.deepEqual(Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)])), cleanBefore);
  assert.equal((await verifyCleanState(db, rerun)).clean, true);
});

test('a changed fixture body aborts the first state guard before any mutation', async t => {
  const db = await seeded(); t.after(() => db.close()); addUsersAndContent(db);
  const plan = await discoverPlan(db);
  db.run('UPDATE posts SET body=? WHERE id=?', 'Concurrent sensitive fixture edit', FIXTURE_CONTENT_IDS.post);
  const before = Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)]));
  await assert.rejects(apply(db, plan), /constraint|SQLITE_CONSTRAINT/i);
  assert.deepEqual(Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)])), before);
  assert.equal(db.one('SELECT count(*) n FROM users').n, 6);
});

test('a changed scoped user set also aborts before mutation', async t => {
  const db = await seeded(); t.after(() => db.close()); addUser(db, A);
  const plan = await discoverPlan(db);
  addUser(db, B, 'admin', 'suspended');
  const before = Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)]));
  await assert.rejects(apply(db, plan), /constraint|SQLITE_CONSTRAINT/i);
  assert.deepEqual(Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)])), before);
});

test('an injected late statement failure rolls back bytes, users, storage, and session versions', async t => {
  const db = await seeded(); t.after(() => db.close()); addUsersAndContent(db);
  const plan = await discoverPlan(db), statements = buildAtomicStatements(plan);
  const pivot = statements.findIndex(({ sql }) => sql.startsWith('DELETE FROM users'));
  assert.ok(pivot > 0);
  statements.splice(pivot + 1, 0, { sql: 'INSERT INTO media_storage(id,used_bytes) VALUES(2,1)', params: [] });
  const before = Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)]));
  await assert.rejects(db.batch(statements), /constraint|SQLITE_CONSTRAINT/i);
  assert.deepEqual(Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)])), before);
  assert.equal(plan.work, true);
});

test('schema, fixture, reference, and media anomalies fail closed', async t => {
  const scenarios = [
    ['missing fixture identity', db => db.run("UPDATE users SET email='missing-fixture@example.invalid' WHERE id=?", studentTwo), /fixture/i],
    ['altered role', db => db.run("UPDATE users SET role_id=(SELECT id FROM roles WHERE name='student') WHERE id=?", organizer), /fixture/i],
    ['case-altered identity', db => db.run('UPDATE users SET email=upper(email) WHERE id=?', organizer), /fixture/i],
    ['unknown schema table', db => db.exec('CREATE TABLE unexpected_future_table(id TEXT)'), /schema/i],
    ['missing migration trigger', db => db.exec('DROP TRIGGER revoke_refresh_on_credential_rotation'), /trigger|migration/i],
    ['unknown future trigger', db => db.exec('CREATE TRIGGER unexpected_trigger AFTER INSERT ON roles BEGIN SELECT 1; END'), /trigger|migration/i],
    ['malformed target UUID', db => db.run("INSERT INTO reports(id,reporter_id,target_type,target_id,reason) VALUES(?,?,'post','not-a-uuid','synthetic')", R(20), studentOne), /UUID/i],
    ['unknown moderation metadata', db => db.run('INSERT INTO moderation_logs(id,moderator_id,action_type,target_type,target_id,metadata) VALUES(?,?,?,?,?,?)', L(20), organizer, 'future', 'user', studentOne, '{"newUserReference":1}'), /metadata|reference/i],
    ['unknown notification type', db => db.run('INSERT INTO notifications(id,user_id,type,title,body,reference_type,reference_id) VALUES(?,?,?,?,?,?,?)', N(20), studentOne, 'future', 'synthetic', 'synthetic', 'new_object', P(98)), /reference/i],
    ['invalid media ledger', db => db.run('UPDATE media_storage SET used_bytes=1 WHERE id=1'), /storage|media/i],
  ];
  for (const [name, arrange, error] of scenarios) await t.test(name, async t => {
    const db = await seeded(); t.after(() => db.close()); arrange(db);
    const before = Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)]));
    await assert.rejects(discoverPlan(db), error);
    assert.deepEqual(Object.fromEntries(TABLES.map(table => [table, plainRows(db, table)])), before);
  });
});

test('all ID binds are validated and parameter lists respect conservative D1 limits', async t => {
  const db = await seeded(); t.after(() => db.close());
  for (let n = 1; n <= 160; n++) {
    const userId = `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    addUser(db, userId, ['student', 'alumni', 'org_rep', 'admin'][n % 4], n % 3 ? 'active' : 'suspended', n % 2 ? 'scrypt:synthetic' : 'demo-token-v1:legacy');
  }
  const plan = await discoverPlan(db), statements = buildAtomicStatements(plan);
  assert.equal(plan.scope.userIds.length, 160);
  assert.equal(plan.aggregates.roles.admin, 40);
  assert.ok(statements.every(({ params = [] }) => params.length <= 100), 'prepared statements stay below conservative D1 bind limit');
  assert.ok(statements.every(({ params = [] }) => params.every(value => value == null || ['string', 'number'].includes(typeof value))));
  await apply(db, plan);
  assert.equal(db.one('SELECT count(*) n FROM users').n, 3);
  assert.equal((await verifyCleanState(db, plan)).clean, true);
});

test('plan tampering cannot substitute arbitrary identifiers', async t => {
  const db = await seeded(); t.after(() => db.close()); addUser(db, A);
  const plan = await discoverPlan(db);
  plan.scope.userIds = [studentOne];
  await assert.rejects(apply(db, plan), /constraint|SQLITE_CONSTRAINT/i);
  assert.equal(db.one('SELECT count(*) n FROM users').n, 4);
});

class RealD1Tools {
  constructor(db) { this.db = db; this.batches = 0; this.pending = Promise.resolve(); }
  prepare(sql) { return this.db.prepare(sql); }
  async batch(statements) {
    this.batches += 1;
    return this.db.batch(statements.map(({ sql, params = [] }) => this.db.prepare(sql).bind(...params)));
  }
  run(sql, ...params) {
    this.pending = this.pending.then(() => this.db.prepare(sql).bind(...params).run());
    return this.pending;
  }
  drain() { return this.pending; }
  async all(sql, ...params) { return (await this.db.prepare(sql).bind(...params).all()).results.map(row => ({ ...row })); }
  one(sql, ...params) { return this.db.prepare(sql).bind(...params).first(); }
  exec(sql) { return this.db.exec(sql); }
}

async function realSnapshot(db) {
  const result = {};
  for (const table of TABLES) {
    const blob = table === 'media_blobs' ? 'media_id,hex(bytes) AS bytes' : '*';
    const { results: rows } = await db.prepare(`SELECT ${blob} FROM ${table}`).all();
    result[table] = rows.map(row => Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return result;
}

async function realBatch(db, statements) {
  return db.batch(statements.map(({ sql, params = [] }) => db.prepare(sql).bind(...params)));
}

test('isolated real D1 proves no-op, atomic rollback, and a convergent apply', { timeout: 120_000 }, async t => {
  const persistPath = await mkdtemp(join(tmpdir(), 'scholarity-cleanup-d1-'));
  let proxy;
  t.after(async () => {
    await proxy?.dispose();
    await rm(persistPath, { recursive: true, force: true, maxRetries: 3 });
  });
  const { getPlatformProxy } = await import('wrangler');
  proxy = await getPlatformProxy({
    configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), environment: 'demo',
    envFiles: [], persist: { path: persistPath }, remoteBindings: false,
  });
  const native = proxy.env.DEMO_DB;
  assert.ok(native?.prepare && native?.batch && native?.exec, 'expected a real local Worker D1 binding');
  const migrations = new URL('../migrations/', import.meta.url);
  const sqlite = new DatabaseSync(':memory:');
  for (const file of (await readdir(migrations)).sort()) sqlite.exec(await readFile(new URL(file, migrations), 'utf8'));
  const sql = sqlite.prepare('SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid').all();
  sqlite.close();
  await native.batch(sql.map(({ sql }) => native.prepare(sql)));
  await native.batch([
    native.prepare("INSERT INTO roles(name) VALUES ('student'),('alumni'),('org_rep'),('admin')"),
    native.prepare('INSERT INTO media_storage(id) VALUES (1)'),
    native.prepare('INSERT INTO upload_headroom(id) VALUES (1)'),
  ]);
  await native.prepare(accountSql(accounts.map(() => 'synthetic-d1-password-hash'))).run();
  const fixture = await readFile(new URL('./fixtures/demo-content.sql', import.meta.url), 'utf8');
  await native.batch(fixture.replace(/^--.*$/gm, '').split(';').map(value => value.trim()).filter(Boolean).map(value => native.prepare(value)));

  const initial = await discoverPlan(native);
  assert.equal(initial.noOp, true);
  assert.deepEqual(buildAtomicStatements(initial), []);
  const untouched = await realSnapshot(native);
  assert.equal((await verifyCleanState(native, initial)).clean, true);
  assert.deepEqual(await realSnapshot(native), untouched);

  const db = new RealD1Tools(native);
  addUsersAndContent(db);
  await db.drain();
  const before = await realSnapshot(native);
  const failedPlan = await discoverPlan(native);
  const failedStatements = buildAtomicStatements(failedPlan);
  const pivot = failedStatements.findIndex(({ sql }) => sql.startsWith('DELETE FROM users'));
  assert.ok(pivot > 0);
  failedStatements.splice(pivot + 1, 0, { sql: 'INSERT INTO media_storage(id,used_bytes) VALUES(2,1)', params: [] });
  await assert.rejects(realBatch(native, failedStatements));
  assert.deepEqual(await realSnapshot(native), before, 'D1 batch rollback preserves every table byte-for-byte');

  const plan = await discoverPlan(native);
  const statements = buildAtomicStatements(plan);
  await realBatch(native, statements);
  const checked = await verifyCleanState(native, plan);
  assert.equal(checked.clean, true, checked.failures.join(','));
  assert.equal(checked.noOp, true);
  assert.deepEqual(checked.tableCounts, plan.tableCounts.expectedPost);
  assert.equal(db.batches, 0, 'the actual D1 batches above use the direct prepared-binding path');
  const final = await realSnapshot(native);
  const rerun = await discoverPlan(native);
  assert.equal(rerun.noOp, true);
  assert.deepEqual(buildAtomicStatements(rerun), []);
  assert.deepEqual(await realSnapshot(native), final, 'clean rerun has no writes or session rotations');
});
