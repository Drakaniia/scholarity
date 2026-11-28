import { createHash } from 'node:crypto';
import { accounts } from './demo-seed.mjs';

/** Pure planning/building utilities for a caller-owned D1Database binding.
 * Execution is deliberately separate: pass buildAtomicStatements(plan) through
 * db.prepare(sql).bind(...params), then one D1Database.batch() call. An empty
 * statement list is the successful, read-only no-op result.
 */

export class CleanupPlanError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CleanupPlanError';
    this.code = code;
  }
}

export const FIXTURE_ACCOUNTS = Object.freeze(accounts.map(({ id, role }) => Object.freeze({ id, role })));
export const FIXTURE_CONTENT_IDS = Object.freeze({
  organization: 'de06ccbd-5201-417d-8a29-c7963eae1010',
  campusLocations: Object.freeze(['de06ccbd-5201-417d-8a29-c7963eae1020', 'de06ccbd-5201-417d-8a29-c7963eae1021']),
  universityInformation: Object.freeze(Array.from({ length: 4 }, (_, i) => `de06ccbd-5201-417d-8a29-c7963eae10${30 + i}`)),
  announcement: 'de06ccbd-5201-417d-8a29-c7963eae1040',
  events: Object.freeze(['de06ccbd-5201-417d-8a29-c7963eae1050', 'de06ccbd-5201-417d-8a29-c7963eae1051']),
  post: 'de06ccbd-5201-417d-8a29-c7963eae1060',
  debate: 'de06ccbd-5201-417d-8a29-c7963eae1070',
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuid = (value, label = 'identifier') => {
  if (typeof value !== 'string' || !UUID.test(value) || value === '00000000-0000-0000-0000-000000000000') {
    throw new CleanupPlanError('invalid_identifier', `Invalid UUID in ${label}; refusing cleanup.`);
  }
  return value.toLowerCase();
};
const fixtureIds = new Set(accounts.map(a => uuid(a.id, 'canonical fixture account')));
if (fixtureIds.size !== 3 || accounts.some(a => typeof a.email !== 'string' || !a.email || typeof a.role !== 'string')) {
  throw new CleanupPlanError('fixture_definition', 'The canonical fixture account source is invalid.');
}
const fixtureIdList = [...fixtureIds].sort();
Object.values(FIXTURE_CONTENT_IDS).flat().forEach(id => uuid(id, 'canonical fixture content'));

// Columns: name|declared type|NOT NULL|primary-key ordinal. Only migration-owned
// application tables are accepted; D1/SQLite bookkeeping is intentionally ignored.
const SCHEMA = Object.freeze({
  roles: 'id|TEXT|1|1,name|TEXT|1|0',
  media_files: 'id|TEXT|1|1,uploader_id|TEXT|0|0,purpose|TEXT|1|0,mime_type|TEXT|1|0,size_bytes|INTEGER|1|0,visibility|TEXT|1|0,created_at|TEXT|1|0',
  users: 'id|TEXT|1|1,email|TEXT|1|0,password_hash|TEXT|1|0,role_id|TEXT|1|0,display_name|TEXT|1|0,bio|TEXT|0|0,student_id_number|TEXT|0|0,college|TEXT|0|0,graduation_year|INTEGER|0|0,avatar_media_id|TEXT|0|0,verification_status|TEXT|1|0,account_status|TEXT|1|0,suspended_until|TEXT|0|0,email_verified_at|TEXT|0|0,session_version|INTEGER|1|0,privacy_consent_at|TEXT|1|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  auth_tokens: 'id|TEXT|1|1,user_id|TEXT|1|0,purpose|TEXT|1|0,token_hash|TEXT|1|0,attempts|INTEGER|1|0,expires_at|TEXT|1|0,used_at|TEXT|0|0,created_at|TEXT|1|0',
  organizations: 'id|TEXT|1|1,name|TEXT|1|0,acronym|TEXT|0|0,description|TEXT|1|0,logo_media_id|TEXT|0|0,status|TEXT|1|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  organization_members: 'id|TEXT|1|1,organization_id|TEXT|1|0,user_id|TEXT|1|0,position|TEXT|0|0,is_rep|INTEGER|1|0,approved_at|TEXT|0|0',
  verification_requests: 'id|TEXT|1|1,user_id|TEXT|1|0,requested_role_id|TEXT|1|0,organization_id|TEXT|0|0,position|TEXT|0|0,document_media_id|TEXT|1|0,status|TEXT|1|0,reviewed_by|TEXT|0|0,review_notes|TEXT|0|0,reviewed_at|TEXT|0|0,created_at|TEXT|1|0',
  refresh_tokens: 'id|TEXT|1|1,user_id|TEXT|1|0,token_hash|TEXT|1|0,family_id|TEXT|1|0,device_info|TEXT|0|0,expires_at|TEXT|1|0,revoked_at|TEXT|0|0,created_at|TEXT|1|0',
  rate_limits: 'bucket|TEXT|1|1,count|INTEGER|1|0,expires_at|TEXT|1|0',
  fcm_tokens: 'id|TEXT|1|1,user_id|TEXT|1|0,token|TEXT|1|0,platform|TEXT|1|0,last_seen_at|TEXT|1|0',
  announcements: 'id|TEXT|1|1,author_id|TEXT|1|0,organization_id|TEXT|0|0,title|TEXT|1|0,body|TEXT|1|0,category|TEXT|1|0,publishing_authority|TEXT|0|0,banner_media_id|TEXT|0|0,pinned|INTEGER|1|0,status|TEXT|1|0,review_notes|TEXT|0|0,published_at|TEXT|0|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  campus_locations: 'id|TEXT|1|1,name|TEXT|1|0,code|TEXT|1|0,category|TEXT|1|0,description|TEXT|1|0,offices|TEXT|0|0,operating_hours|TEXT|0|0,latitude|REAL|1|0,longitude|REAL|1|0,svg_x|REAL|1|0,svg_y|REAL|1|0,photo_media_id|TEXT|0|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  events: 'id|TEXT|1|1,author_id|TEXT|1|0,organization_id|TEXT|0|0,campus_location_id|TEXT|0|0,title|TEXT|1|0,description|TEXT|1|0,category|TEXT|1|0,venue|TEXT|0|0,starts_at|TEXT|1|0,ends_at|TEXT|1|0,cover_media_id|TEXT|0|0,status|TEXT|1|0,review_notes|TEXT|0|0,reminder_sent_at|TEXT|0|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  university_information: 'id|TEXT|1|1,slug|TEXT|1|0,title|TEXT|1|0,section|TEXT|1|0,content|TEXT|1|0,sort_order|INTEGER|1|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  posts: 'id|TEXT|1|1,author_id|TEXT|1|0,title|TEXT|0|0,body|TEXT|1|0,category|TEXT|1|0,media_id|TEXT|0|0,is_anonymous|INTEGER|1|0,status|TEXT|1|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  post_reactions: 'post_id|TEXT|1|1,user_id|TEXT|1|2,created_at|TEXT|1|0',
  comments: 'id|TEXT|1|1,post_id|TEXT|1|0,author_id|TEXT|1|0,parent_comment_id|TEXT|0|0,body|TEXT|1|0,is_anonymous|INTEGER|1|0,status|TEXT|1|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  debates: 'id|TEXT|1|1,creator_id|TEXT|1|0,topic|TEXT|1|0,description|TEXT|1|0,category|TEXT|1|0,status|TEXT|1|0,created_at|TEXT|1|0,updated_at|TEXT|1|0',
  debate_replies: 'id|TEXT|1|1,debate_id|TEXT|1|0,author_id|TEXT|1|0,parent_reply_id|TEXT|0|0,stance|TEXT|1|0,body|TEXT|1|0,upvote_count|INTEGER|1|0,status|TEXT|1|0,created_at|TEXT|1|0',
  debate_reply_upvotes: 'reply_id|TEXT|1|1,user_id|TEXT|1|2',
  reports: 'id|TEXT|1|1,reporter_id|TEXT|1|0,target_type|TEXT|1|0,target_id|TEXT|1|0,reason|TEXT|1|0,details|TEXT|0|0,status|TEXT|1|0,reviewed_by|TEXT|0|0,reviewed_at|TEXT|0|0,created_at|TEXT|1|0',
  moderation_logs: 'id|TEXT|1|1,moderator_id|TEXT|1|0,action_type|TEXT|1|0,target_type|TEXT|1|0,target_id|TEXT|0|0,reason|TEXT|0|0,metadata|TEXT|1|0,created_at|TEXT|1|0',
  notifications: 'id|TEXT|1|1,user_id|TEXT|1|0,type|TEXT|1|0,title|TEXT|1|0,body|TEXT|1|0,reference_type|TEXT|0|0,reference_id|TEXT|0|0,is_read|INTEGER|1|0,created_at|TEXT|1|0',
  media_blobs: 'media_id|TEXT|1|1,bytes|BLOB|1|0',
  media_storage: 'id|INTEGER|0|1,used_bytes|INTEGER|1|0',
  upload_headroom: 'id|INTEGER|0|1,observed_size|INTEGER|1|0,reserved_bytes|INTEGER|1|0,measured_at|TEXT|0|0',
});
const COLUMNS = Object.fromEntries(Object.entries(SCHEMA).map(([table, packed]) => [table, packed.split(',').map(column => {
  const [name, type, notnull, pk] = column.split('|');
  return { name, type, notnull: Number(notnull), pk: Number(pk) };
})]));
const PRIMARY_KEYS = Object.fromEntries(Object.entries(COLUMNS).map(([table, cols]) => [table, cols.filter(c => c.pk).sort((a, b) => a.pk - b.pk).map(c => c.name)]));

// from>table.to:on_delete. Foreign keys not needed by this graph, or with a
// different action than the reviewed migration, are an unsupported schema.
const FOREIGN_KEYS = {
  media_files: ['uploader_id>users.id:SET NULL'],
  users: ['role_id>roles.id:NO ACTION', 'avatar_media_id>media_files.id:SET NULL'],
  auth_tokens: ['user_id>users.id:CASCADE'],
  organizations: ['logo_media_id>media_files.id:SET NULL'],
  organization_members: ['organization_id>organizations.id:CASCADE', 'user_id>users.id:CASCADE'],
  verification_requests: ['user_id>users.id:CASCADE', 'requested_role_id>roles.id:NO ACTION', 'organization_id>organizations.id:SET NULL', 'document_media_id>media_files.id:NO ACTION', 'reviewed_by>users.id:NO ACTION'],
  refresh_tokens: ['user_id>users.id:CASCADE'], fcm_tokens: ['user_id>users.id:CASCADE'],
  announcements: ['author_id>users.id:NO ACTION', 'organization_id>organizations.id:SET NULL', 'banner_media_id>media_files.id:SET NULL'],
  campus_locations: ['photo_media_id>media_files.id:SET NULL'],
  events: ['author_id>users.id:NO ACTION', 'organization_id>organizations.id:SET NULL', 'campus_location_id>campus_locations.id:SET NULL', 'cover_media_id>media_files.id:SET NULL'],
  posts: ['author_id>users.id:NO ACTION', 'media_id>media_files.id:SET NULL'],
  post_reactions: ['post_id>posts.id:CASCADE', 'user_id>users.id:CASCADE'],
  comments: ['post_id>posts.id:CASCADE', 'author_id>users.id:NO ACTION', 'parent_comment_id>comments.id:CASCADE'],
  debates: ['creator_id>users.id:NO ACTION'],
  debate_replies: ['debate_id>debates.id:CASCADE', 'author_id>users.id:NO ACTION', 'parent_reply_id>debate_replies.id:CASCADE'],
  debate_reply_upvotes: ['reply_id>debate_replies.id:CASCADE', 'user_id>users.id:CASCADE'],
  reports: ['reporter_id>users.id:NO ACTION', 'reviewed_by>users.id:NO ACTION'],
  moderation_logs: ['moderator_id>users.id:NO ACTION'], notifications: ['user_id>users.id:CASCADE'],
  media_blobs: ['media_id>media_files.id:CASCADE'],
};
Object.keys(SCHEMA).forEach(table => { FOREIGN_KEYS[table] ??= []; });
Object.freeze(FOREIGN_KEYS);
const TRIGGERS = Object.freeze({
  media_blobs_validate_insert: 'media_blobs', media_blobs_count_insert: 'media_blobs',
  media_blobs_count_delete: 'media_blobs', media_blobs_immutable: 'media_blobs',
  media_files_pin_blob_size: 'media_files', revoke_refresh_on_credential_rotation: 'users',
});

// Non-sensitive relational shape used by the SQL compare-and-swap guard. Raw
// preservation rows are separately guarded only for fixture/reference content.
const SHAPES = Object.freeze({
  roles: ['id', 'name'],
  media_files: ['id', 'uploader_id', 'purpose', 'mime_type', 'size_bytes', 'visibility', 'created_at'],
  users: ['id', 'role_id', 'verification_status', 'account_status', 'session_version'],
  auth_tokens: ['id', 'user_id', 'purpose', 'expires_at', 'used_at', 'created_at'],
  organizations: ['id', 'status', 'logo_media_id'],
  organization_members: ['id', 'organization_id', 'user_id', 'is_rep', 'approved_at'],
  verification_requests: ['id', 'user_id', 'requested_role_id', 'organization_id', 'document_media_id', 'status', 'reviewed_by', 'reviewed_at', 'created_at'],
  refresh_tokens: ['id', 'user_id', 'expires_at', 'revoked_at', 'created_at'],
  rate_limits: ['bucket', 'count', 'expires_at'], fcm_tokens: ['id', 'user_id', 'platform', 'last_seen_at'],
  announcements: ['id', 'author_id', 'organization_id', 'banner_media_id', 'status', 'published_at', 'created_at', 'updated_at'],
  campus_locations: ['id', 'photo_media_id'],
  events: ['id', 'author_id', 'organization_id', 'campus_location_id', 'cover_media_id', 'status', 'reminder_sent_at', 'created_at', 'updated_at'],
  university_information: ['id'], posts: ['id', 'author_id', 'media_id', 'status', 'created_at', 'updated_at'],
  post_reactions: ['post_id', 'user_id', 'created_at'],
  comments: ['id', 'post_id', 'author_id', 'parent_comment_id', 'status', 'created_at', 'updated_at'],
  debates: ['id', 'creator_id', 'status', 'created_at', 'updated_at'],
  debate_replies: ['id', 'debate_id', 'author_id', 'parent_reply_id', 'upvote_count', 'status', 'created_at'],
  debate_reply_upvotes: ['reply_id', 'user_id'],
  reports: ['id', 'reporter_id', 'target_type', 'target_id', 'status', 'reviewed_by', 'reviewed_at', 'created_at'],
  moderation_logs: ['id', 'moderator_id', 'action_type', 'target_type', 'target_id', 'metadata', 'created_at'],
  notifications: ['id', 'user_id', 'reference_type', 'reference_id', 'is_read', 'created_at'],
  media_blobs: ['media_id', 'byte_length'], media_storage: ['id', 'used_bytes'],
  upload_headroom: ['id', 'observed_size', 'reserved_bytes', 'measured_at'],
});

const ID_COLUMNS = ['id', 'uploader_id', 'role_id', 'avatar_media_id', 'user_id', 'organization_id', 'requested_role_id', 'document_media_id', 'reviewed_by', 'author_id', 'logo_media_id', 'banner_media_id', 'campus_location_id', 'cover_media_id', 'media_id', 'post_id', 'parent_comment_id', 'creator_id', 'parent_reply_id', 'reply_id', 'reporter_id', 'moderator_id', 'reference_id', 'target_id'];
const INTERNAL = Symbol('scholarity.cleanup.internal');
const MAX_PARAMS_PER_ID = 75;
const MAX_COMPOSITE_PAIRS = 40;
const ids = iterable => [...new Set(iterable)].sort();
const byId = rows => new Map(rows.map(row => [uuid(row.id), row]));
const has = (set, value) => value != null && set.has(value);
const isTable = table => Object.hasOwn(SCHEMA, table);
const quoteLiteral = value => {
  if (value == null) return 'NULL';
  if (typeof value === 'number' || typeof value === 'bigint') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new CleanupPlanError('invalid_number', 'Non-finite database number.');
    return String(value);
  }
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString('hex').toUpperCase()}'`;
  throw new CleanupPlanError('invalid_value', `Unsupported SQLite value type ${typeof value}.`);
};
const shape = (table, rows) => rows.map(row => SHAPES[table].map(column => quoteLiteral(row[column])).join('\x1f')).join('\x1e');
const stableRows = rows => [...rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const digest = value => createHash('sha256').update(value).digest('hex');
const rowDigest = row => digest(JSON.stringify(row, (_, value) => value instanceof Uint8Array ? { hex: Buffer.from(value).toString('hex') } : value));
const canonicalDigest = rows => digest(stableRows(rows).map(rowDigest).join('\n'));
const sortedRows = (table, rows) => [...rows].sort((a, b) => {
  for (const key of PRIMARY_KEYS[table]) {
    const aa = a[key] ?? '', bb = b[key] ?? '';
    if (aa < bb) return -1;
    if (aa > bb) return 1;
  }
  return 0;
});

async function select(db, sql, params = []) {
  let result;
  try { result = await db.prepare(sql).bind(...params).all(); }
  catch (error) { throw new CleanupPlanError('query_failed', `Cleanup discovery query failed: ${error.message}`); }
  if (!Array.isArray(result?.results)) throw new CleanupPlanError('invalid_binding', 'The D1-compatible binding did not return a results array.');
  return result.results.map(row => ({ ...row }));
}
const preparedSelect = (table, projection = '*') => `SELECT ${projection} FROM ${table} ORDER BY ${PRIMARY_KEYS[table].join(', ')}`;

async function validateSchema(db) {
  const objects = await select(db, "SELECT type,name,tbl_name FROM sqlite_master WHERE type IN ('table','trigger') ORDER BY type,name");
  const applicationTables = objects.filter(o => o.type === 'table' && !o.name.startsWith('sqlite_') && !o.name.startsWith('_cf_') && o.name !== 'd1_migrations').map(o => o.name).sort();
  const wantedTables = Object.keys(SCHEMA).sort();
  if (JSON.stringify(applicationTables) !== JSON.stringify(wantedTables)) {
    throw new CleanupPlanError('unsupported_schema', 'Application tables do not exactly match the reviewed cleanup schema.');
  }
  for (const table of wantedTables) {
    const actual = await select(db, `PRAGMA table_info("${table}")`);
    const received = actual.map(({ name, type, notnull, pk }) => ({ name, type: String(type).toUpperCase(), notnull, pk }));
    if (JSON.stringify(received) !== JSON.stringify(COLUMNS[table])) {
      throw new CleanupPlanError('unsupported_schema', `Table ${table} does not match the reviewed columns.`);
    }
    const keys = await select(db, `PRAGMA foreign_key_list("${table}")`);
    const receivedKeys = keys.map(k => `${k.from}>${k.table}.${k.to ?? k.from}:${k.on_delete}`).sort();
    if (JSON.stringify(receivedKeys) !== JSON.stringify([...FOREIGN_KEYS[table]].sort())) {
      throw new CleanupPlanError('unsupported_schema', `Table ${table} does not match the reviewed foreign keys.`);
    }
  }
  const actualTriggers = objects.filter(o => o.type === 'trigger' && !o.name.startsWith('sqlite_'));
  if (actualTriggers.length !== Object.keys(TRIGGERS).length || actualTriggers.some(t => TRIGGERS[t.name] !== t.tbl_name)) {
    throw new CleanupPlanError('unsupported_migration', 'Required storage/session triggers are missing or unexpected triggers are present.');
  }
}

function validateFixtures(data) {
  const userRows = byId(data.users), roleRows = byId(data.roles);
  if (data.roles.length !== 4 || JSON.stringify(data.roles.map(r => r.name).sort()) !== JSON.stringify(['admin', 'alumni', 'org_rep', 'student'])) {
    throw new CleanupPlanError('invalid_roles', 'The four canonical roles must exist exactly once.');
  }
  for (const account of accounts) {
    const id = uuid(account.id), row = userRows.get(id);
    if (!row || row.email !== account.email || roleRows.get(row.role_id)?.name !== account.role) {
      throw new CleanupPlanError('fixture_integrity', 'A fixture UUID/email/role does not match the canonical account source.');
    }
    const claims = data.users.filter(u => u.id === id || (typeof u.email === 'string' && u.email.toLowerCase() === account.email.toLowerCase()));
    if (claims.length !== 1 || claims[0] !== row) throw new CleanupPlanError('fixture_collision', 'A fixture UUID/email has a conflicting identity claim.');
  }
  const mustExist = [
    ['organizations', [FIXTURE_CONTENT_IDS.organization]],
    ['campus_locations', FIXTURE_CONTENT_IDS.campusLocations],
    ['university_information', FIXTURE_CONTENT_IDS.universityInformation],
    ['announcements', [FIXTURE_CONTENT_IDS.announcement]], ['events', FIXTURE_CONTENT_IDS.events],
    ['posts', [FIXTURE_CONTENT_IDS.post]], ['debates', [FIXTURE_CONTENT_IDS.debate]],
  ];
  for (const [table, expected] of mustExist) {
    const present = byId(data[table]);
    for (const id of expected) if (!present.has(uuid(id))) throw new CleanupPlanError('fixture_content', `Stable fixture content is missing from ${table}.`);
  }
  const stableAuthors = [
    ['announcements', FIXTURE_CONTENT_IDS.announcement, accounts[0].id],
    ['events', FIXTURE_CONTENT_IDS.events[0], accounts[0].id], ['events', FIXTURE_CONTENT_IDS.events[1], accounts[0].id],
    ['posts', FIXTURE_CONTENT_IDS.post, accounts[1].id], ['debates', FIXTURE_CONTENT_IDS.debate, accounts[2].id],
  ];
  for (const [table, id, author] of stableAuthors) {
    const row = byId(data[table]).get(id);
    if (row[table === 'debates' ? 'creator_id' : 'author_id'] !== author) {
      throw new CleanupPlanError('fixture_content', 'Stable fixture content has an unsupported non-fixture author.');
    }
  }
}

function transitiveChildren(rows, roots, parentColumn) {
  const result = new Set(roots);
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) if (!result.has(row.id) && has(result, row[parentColumn])) {
      result.add(row.id); changed = true;
    }
  }
  return result;
}
// Return descendant levels first, making every deletion an explicit direct delete.
function deletionLevels(rows, scoped, parentColumn) {
  const children = new Map();
  for (const row of rows) if (scoped.has(row.id) && has(scoped, row[parentColumn])) {
    const list = children.get(row[parentColumn]) ?? []; list.push(row.id); children.set(row[parentColumn], list);
  }
  const memo = new Map(), visiting = new Set();
  function level(id) {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) throw new CleanupPlanError('cyclic_content', 'A cyclic comment/reply parent graph is unsupported.');
    visiting.add(id);
    const value = 1 + Math.max(-1, ...(children.get(id) ?? []).map(level));
    visiting.delete(id); memo.set(id, value); return value;
  }
  const levels = new Map();
  for (const id of scoped) {
    const value = level(id), list = levels.get(value) ?? []; list.push(id); levels.set(value, list);
  }
  return [...levels].sort((a, b) => a[0] - b[0]).map(([, value]) => ids(value));
}

const TARGET_TABLES = Object.freeze({
  post: 'posts', comment: 'comments', debate_reply: 'debate_replies', debate: 'debates',
  announcement: 'announcements', event: 'events', verification: 'verification_requests',
  verification_request: 'verification_requests', organization: 'organizations', user: 'users', report: 'reports',
});
const LOG_KEYS = new Set(['userId', 'subjectUserId', 'role', 'suspendedUntil', 'permanent', 'reportId', 'from', 'status']);
function validateReferences(data) {
  for (const table of Object.keys(SCHEMA)) for (const row of data[table]) {
    for (const column of ID_COLUMNS) {
      if (column === 'id' && ['media_storage', 'upload_headroom'].includes(table)) continue;
      if (Object.hasOwn(row, column) && row[column] != null) uuid(row[column], `${table}.${column}`);
    }
  }
  for (const row of data.reports) if (!['post', 'comment', 'debate_reply'].includes(row.target_type)) {
    throw new CleanupPlanError('unsupported_reference', 'A report has an unsupported target type.');
  }
  for (const notification of data.notifications) {
    if ((notification.reference_type == null) !== (notification.reference_id == null)) {
      throw new CleanupPlanError('unsupported_reference', 'A notification has a partial polymorphic reference.');
    }
    if (notification.reference_type != null && !Object.hasOwn(TARGET_TABLES, notification.reference_type)) {
      throw new CleanupPlanError('unsupported_reference', 'A notification has an unsupported reference type.');
    }
  }
  for (const log of data.moderation_logs) {
    if (!Object.hasOwn(TARGET_TABLES, log.target_type)) throw new CleanupPlanError('unsupported_reference', 'A moderation log has an unsupported target type.');
    let metadata;
    try { metadata = JSON.parse(log.metadata); } catch { throw new CleanupPlanError('unsupported_reference', 'Moderation metadata is not valid JSON.'); }
    if (!metadata || Array.isArray(metadata) || typeof metadata !== 'object') throw new CleanupPlanError('unsupported_reference', 'Moderation metadata must be a JSON object.');
    for (const [key, value] of Object.entries(metadata)) {
      if (!LOG_KEYS.has(key)) throw new CleanupPlanError('unsupported_reference', `Unexpected moderation metadata field ${key}; review required.`);
      if (['userId', 'subjectUserId', 'reportId'].includes(key)) uuid(value, `moderation_logs.metadata.${key}`);
    }
  }
}

function preserve(context, table, rows) { if (rows.length) context.preserved[table] = sortedRows(table, rows).map(row => ({ ...row })); }

function buildPlan(data) {
  validateFixtures(data); validateReferences(data);
  const users = byId(data.users), roles = byId(data.roles);
  const deletedUsers = new Set(data.users.filter(row => !fixtureIds.has(row.id)).map(row => row.id));
  const deletedPosts = new Set(data.posts.filter(row => deletedUsers.has(row.author_id)).map(row => row.id));
  const deletedDebates = new Set(data.debates.filter(row => deletedUsers.has(row.creator_id)).map(row => row.id));
  const deletedComments = transitiveChildren(data.comments, new Set(data.comments.filter(row => deletedUsers.has(row.author_id) || deletedPosts.has(row.post_id)).map(row => row.id)), 'parent_comment_id');
  const deletedReplies = transitiveChildren(data.debate_replies, new Set(data.debate_replies.filter(row => deletedUsers.has(row.author_id) || deletedDebates.has(row.debate_id)).map(row => row.id)), 'parent_reply_id');
  const deletedAnnouncements = new Set(data.announcements.filter(row => deletedUsers.has(row.author_id)).map(row => row.id));
  const deletedEvents = new Set(data.events.filter(row => deletedUsers.has(row.author_id)).map(row => row.id));
  const deletedVerifications = new Set(data.verification_requests.filter(row => deletedUsers.has(row.user_id)).map(row => row.id));
  const reactionKeys = data.post_reactions.filter(row => deletedUsers.has(row.user_id) || deletedPosts.has(row.post_id)).map(row => ({ post_id: row.post_id, user_id: row.user_id }));
  const upvoteKeys = data.debate_reply_upvotes.filter(row => deletedUsers.has(row.user_id) || deletedReplies.has(row.reply_id)).map(row => ({ reply_id: row.reply_id, user_id: row.user_id }));

  const contentSets = { posts: deletedPosts, comments: deletedComments, debate_replies: deletedReplies, debates: deletedDebates, announcements: deletedAnnouncements, events: deletedEvents, verification_requests: deletedVerifications, users: deletedUsers };
  const staleReference = (table, id) => !byId(data[table]).has(id) || has(contentSets[table], id);
  const deletedReports = new Set(data.reports.filter(row => deletedUsers.has(row.reporter_id) || staleReference(TARGET_TABLES[row.target_type], row.target_id)).map(row => row.id));

  const deletedOrganizations = new Set(), organizationReasons = [];
  for (const org of data.organizations) {
    if (org.id === FIXTURE_CONTENT_IDS.organization) { organizationReasons.push({ id: org.id, disposition: 'retain', reason: 'stable_fixture_organization' }); continue; }
    const member = data.organization_members.some(row => row.organization_id === org.id && !deletedUsers.has(row.user_id));
    const announcement = data.announcements.some(row => row.organization_id === org.id && !deletedAnnouncements.has(row.id));
    const event = data.events.some(row => row.organization_id === org.id && !deletedEvents.has(row.id));
    const verification = data.verification_requests.some(row => row.organization_id === org.id && !deletedVerifications.has(row.id));
    if (member || announcement || event || verification) {
      const reasons = [member && 'surviving_member', announcement && 'surviving_announcement', event && 'surviving_event', verification && 'surviving_verification'].filter(Boolean);
      organizationReasons.push({ id: org.id, disposition: 'retain', reason: reasons.join(',') });
    } else { deletedOrganizations.add(org.id); organizationReasons.push({ id: org.id, disposition: 'delete', reason: 'empty_without_surviving_reference' }); }
  }
  contentSets.organizations = deletedOrganizations; contentSets.reports = deletedReports;

  const deletedNotifications = new Set(data.notifications.filter(row => deletedUsers.has(row.user_id) || (row.reference_id != null && staleReference(TARGET_TABLES[row.reference_type], row.reference_id))).map(row => row.id));
  const deletedLogs = new Set();
  for (const log of data.moderation_logs) {
    const metadata = JSON.parse(log.metadata);
    const references = ['userId', 'subjectUserId'].map(key => metadata[key]).filter(value => value != null);
    const badMetadataUser = references.some(id => !users.has(id) || deletedUsers.has(id));
    const badReport = metadata.reportId != null && staleReference('reports', metadata.reportId);
    const badTarget = log.target_id != null && staleReference(TARGET_TABLES[log.target_type], log.target_id);
    if (deletedUsers.has(log.moderator_id) || badMetadataUser || badReport || badTarget) deletedLogs.add(log.id);
  }
  const deletedMemberships = new Set(data.organization_members.filter(row => deletedUsers.has(row.user_id)).map(row => row.id));
  const deletedMediaBeforeReferences = new Set();
  const referenced = new Set();
  const addReference = value => { if (value != null) referenced.add(value); };
  for (const row of data.users) if (!deletedUsers.has(row.id)) addReference(row.avatar_media_id);
  for (const row of data.organizations) if (!deletedOrganizations.has(row.id)) addReference(row.logo_media_id);
  for (const row of data.announcements) if (!deletedAnnouncements.has(row.id)) addReference(row.banner_media_id);
  for (const row of data.events) if (!deletedEvents.has(row.id)) addReference(row.cover_media_id);
  for (const row of data.posts) if (!deletedPosts.has(row.id)) addReference(row.media_id);
  for (const row of data.verification_requests) if (!deletedVerifications.has(row.id)) addReference(row.document_media_id);
  for (const row of data.campus_locations) addReference(row.photo_media_id);
  for (const row of data.media_files) if (!referenced.has(row.id)) deletedMediaBeforeReferences.add(row.id);
  const orphanMediaIds = ids([...deletedMediaBeforeReferences].filter(id => {
    const file = data.media_files.find(row => row.id === id); return file.uploader_id == null || !deletedUsers.has(file.uploader_id);
  }));
  const ownerMediaIds = ids([...deletedMediaBeforeReferences].filter(id => !orphanMediaIds.includes(id)));

  const blobSizes = new Map(data.media_blobs.map(row => [uuid(row.media_id, 'media_blobs.media_id'), row.byte_length]));
  const fileById = byId(data.media_files);
  let actualBytes = 0;
  for (const file of data.media_files) {
    const size = blobSizes.get(file.id);
    if (size != null && size !== file.size_bytes) throw new CleanupPlanError('invalid_media', 'A media blob length differs from its metadata.');
    if (size == null && referenced.has(file.id)) throw new CleanupPlanError('invalid_media', 'Surviving content references media without a blob.');
    actualBytes += size ?? 0;
  }
  for (const id of blobSizes.keys()) if (!fileById.has(id)) throw new CleanupPlanError('invalid_media', 'A media blob has no owning metadata row.');
  if (data.media_storage.length !== 1 || data.media_storage[0].id !== 1 || data.media_storage[0].used_bytes !== actualBytes) {
    throw new CleanupPlanError('invalid_media_accounting', 'Media storage accounting does not match real blob bytes; no automatic counter repair is safe.');
  }
  if (data.upload_headroom.length !== 1 || data.upload_headroom[0].id !== 1) throw new CleanupPlanError('invalid_headroom', 'The upload_headroom singleton is invalid.');
  const deletedBytes = [...deletedMediaBeforeReferences].reduce((sum, id) => sum + (blobSizes.get(id) ?? 0), 0);
  const retainedBytes = actualBytes - deletedBytes;

  const nonFixtureSessions = {
    authTokenIds: ids(data.auth_tokens.filter(row => deletedUsers.has(row.user_id)).map(row => row.id)),
    refreshTokenIds: ids(data.refresh_tokens.filter(row => deletedUsers.has(row.user_id)).map(row => row.id)),
    deviceTokenIds: ids(data.fcm_tokens.filter(row => deletedUsers.has(row.user_id)).map(row => row.id)),
  };
  const fixtureSessions = {
    authTokenIds: ids(data.auth_tokens.filter(row => fixtureIds.has(row.user_id)).map(row => row.id)),
    refreshTokenIds: ids(data.refresh_tokens.filter(row => fixtureIds.has(row.user_id)).map(row => row.id)),
    deviceTokenIds: ids(data.fcm_tokens.filter(row => fixtureIds.has(row.user_id)).map(row => row.id)),
  };
  const reviewerReports = ids(data.reports.filter(row => !deletedReports.has(row.id) && has(deletedUsers, row.reviewed_by)).map(row => row.id));
  const reviewerVerifications = ids(data.verification_requests.filter(row => !deletedVerifications.has(row.id) && has(deletedUsers, row.reviewed_by)).map(row => row.id));
  const recountedReplies = ids(data.debate_replies.filter(row => !deletedReplies.has(row.id) && data.debate_reply_upvotes.some(vote => vote.reply_id === row.id && deletedUsers.has(vote.user_id))).map(row => row.id));
  const headroom = data.upload_headroom[0];
  const resetHeadroom = headroom.reserved_bytes !== 0 || headroom.observed_size !== 0 || headroom.measured_at != null;
  const scope = {
    userIds: ids(deletedUsers), announcementIds: ids(deletedAnnouncements), eventIds: ids(deletedEvents),
    postIds: ids(deletedPosts), commentIds: ids(deletedComments), reactionKeys,
    debateIds: ids(deletedDebates), replyIds: ids(deletedReplies), upvoteKeys,
    verificationRequestIds: ids(deletedVerifications), notificationIds: ids(deletedNotifications),
    reportIds: ids(deletedReports), moderationLogIds: ids(deletedLogs), membershipIds: ids(deletedMemberships),
    organizationIds: ids(deletedOrganizations), mediaIds: ids(deletedMediaBeforeReferences), ...nonFixtureSessions,
  };
  const scalarWork = Object.values(scope).some(value => value.length > 0) || Object.values(fixtureSessions).some(value => value.length > 0)
    || data.rate_limits.length > 0 || resetHeadroom || reviewerReports.length > 0 || reviewerVerifications.length > 0 || recountedReplies.length > 0;
  const aggregates = {};
  const bump = (key, value) => { aggregates[key] ??= {}; aggregates[key][value] = (aggregates[key][value] ?? 0) + 1; };
  for (const row of data.users) if (deletedUsers.has(row.id)) {
    bump('roles', roles.get(row.role_id)?.name ?? 'unknown'); bump('accountStatus', row.account_status); bump('verificationStatus', row.verification_status);
    bump('credentialFormat', typeof row.password_hash === 'string' && row.password_hash.startsWith('demo-token-v1') ? 'legacy_demo_token_v1' : 'password_or_other');
  }

  const internal = { data, shapes: {}, preserved: {}, commentLevels: deletionLevels(data.comments, deletedComments, 'parent_comment_id'), replyLevels: deletionLevels(data.debate_replies, deletedReplies, 'parent_reply_id') };
  // Every relational/graph mutation invalidates the compare-and-swap guard.
  for (const table of Object.keys(SHAPES)) internal.shapes[table] = shape(table, data[table]);

  for (const table of ['users']) preserve(internal, table, data[table].filter(row => fixtureIds.has(row.id)));
  for (const table of ['campus_locations', 'university_information']) preserve(internal, table, data[table]);
  preserve(internal, 'organizations', data.organizations.filter(row => !deletedOrganizations.has(row.id)));
  preserve(internal, 'announcements', data.announcements.filter(row => fixtureIds.has(row.author_id) && !deletedAnnouncements.has(row.id)));
  preserve(internal, 'events', data.events.filter(row => fixtureIds.has(row.author_id) && !deletedEvents.has(row.id)));
  preserve(internal, 'posts', data.posts.filter(row => fixtureIds.has(row.author_id) && !deletedPosts.has(row.id)));
  preserve(internal, 'comments', data.comments.filter(row => fixtureIds.has(row.author_id) && !deletedComments.has(row.id)));
  preserve(internal, 'debates', data.debates.filter(row => fixtureIds.has(row.creator_id) && !deletedDebates.has(row.id)));
  preserve(internal, 'debate_replies', data.debate_replies.filter(row => fixtureIds.has(row.author_id) && !deletedReplies.has(row.id)));
  preserve(internal, 'verification_requests', data.verification_requests.filter(row => fixtureIds.has(row.user_id) && !deletedVerifications.has(row.id)));
  preserve(internal, 'reports', data.reports.filter(row => fixtureIds.has(row.reporter_id) && !deletedReports.has(row.id)));
  preserve(internal, 'notifications', data.notifications.filter(row => fixtureIds.has(row.user_id) && !deletedNotifications.has(row.id)));
  preserve(internal, 'organization_members', data.organization_members.filter(row => fixtureIds.has(row.user_id)));
  preserve(internal, 'media_files', data.media_files.filter(row => !deletedMediaBeforeReferences.has(row.id)));

  // Post-state snapshots allow the handful of intentional, derived changes while
  // preserving every profile field/hash/timestamp and all fixture content bytes.
  for (const rows of Object.values(internal.preserved)) for (const row of rows) {
    if (Object.hasOwn(row, 'session_version') && scalarWork) row.session_version += 1;
    if (Object.hasOwn(row, 'uploader_id') && has(deletedUsers, row.uploader_id)) row.uploader_id = null;
    if (Object.hasOwn(row, 'reviewed_by') && has(deletedUsers, row.reviewed_by)) row.reviewed_by = null;
    if (Object.hasOwn(row, 'upvote_count') && recountedReplies.includes(row.id)) {
      row.upvote_count = data.debate_reply_upvotes.filter(vote => vote.reply_id === row.id && !deletedUsers.has(vote.user_id)).length;
    }
  }
  const preservation = Object.fromEntries(Object.entries(internal.preserved).map(([table, rows]) => [table, { rowCount: rows.length, digest: canonicalDigest(rows) }]));
  const pre = Object.fromEntries(Object.keys(SCHEMA).sort().map(table => [table, data[table].length]));
  const post = { ...pre };
  const remainingRows = {
    users: scope.userIds, announcements: scope.announcementIds, events: scope.eventIds,
    posts: scope.postIds, comments: scope.commentIds, post_reactions: scope.reactionKeys,
    debates: scope.debateIds, debate_replies: scope.replyIds, debate_reply_upvotes: scope.upvoteKeys,
    verification_requests: scope.verificationRequestIds, notifications: scope.notificationIds,
    reports: scope.reportIds, moderation_logs: scope.moderationLogIds,
    organization_members: scope.membershipIds, organizations: scope.organizationIds,
    media_files: scope.mediaIds, auth_tokens: ids([...scope.authTokenIds, ...fixtureSessions.authTokenIds]),
    refresh_tokens: ids([...scope.refreshTokenIds, ...fixtureSessions.refreshTokenIds]),
    fcm_tokens: ids([...scope.deviceTokenIds, ...fixtureSessions.deviceTokenIds]),
    media_blobs: ids([...deletedMediaBeforeReferences].filter(id => blobSizes.has(id))),
  };
  for (const [table, removed] of Object.entries(remainingRows)) post[table] -= removed.length;
  post.rate_limits = 0;
  const tableCounts = Object.freeze({ pre: Object.freeze(pre), expectedPost: Object.freeze(post) });
  const plan = {
    version: 1, noOp: !scalarWork, work: scalarWork,
    fixtureUserIds: fixtureIdList,
    fixtureSessionVersions: Object.fromEntries(fixtureIdList.map(id => [id, users.get(id).session_version])),
    aggregates, scope, fixtureSessions, tableCounts,
    organizations: organizationReasons.sort((a, b) => a.id.localeCompare(b.id)),
    media: {
      deleteIds: ids(deletedMediaBeforeReferences), ownerDeleteIds: ownerMediaIds, orphanDeleteIds: orphanMediaIds,
      retainIds: ids([...referenced]), deletedBytes, retainedBytes, currentBytes: actualBytes, expectedBytes: retainedBytes,
    },
    derivedChanges: { reviewerReportIds: reviewerReports, reviewerVerificationIds: reviewerVerifications, recountReplyIds: recountedReplies, resetHeadroom, rateLimitCount: data.rate_limits.length },
    preservation,
  };
  if (!scalarWork) mediaAssert(plan.media.deletedBytes === 0 && plan.media.currentBytes === plan.media.expectedBytes);
  Object.defineProperty(plan, INTERNAL, { enumerable: false, value: internal });
  return plan;
}
function mediaAssert(value) { if (!value) throw new CleanupPlanError('invalid_media_accounting', 'Invalid media reconciliation.'); }

/** Fully validate the schema/fixtures and discover a deterministic cleanup manifest. */
export async function discoverPlan(db) {
  if (!db || typeof db.prepare !== 'function') throw new CleanupPlanError('invalid_binding', 'A D1Database-compatible binding is required.');
  await validateSchema(db);
  const data = {};
  for (const table of Object.keys(SCHEMA)) {
    const projection = table === 'media_blobs' ? 'media_id,length(bytes) AS byte_length' : '*';
    data[table] = await select(db, preparedSelect(table, projection));
  }
  return buildPlan(data);
}

function placeholders(values) { return values.map(() => '?').join(','); }
function chunks(values, size) { return Array.from({ length: Math.ceil(values.length / size) }, (_, i) => values.slice(i * size, (i + 1) * size)); }
function stateGuard(condition, params = []) {
  // A changed condition attempts to replace a constrained singleton and raises a
  // constraint error. With an unchanged condition this is a zero-row no-op.
  return { sql: `INSERT INTO media_storage(id,used_bytes) SELECT 1,-1 WHERE NOT (${condition})`, params };
}
function mutation(statements, sql, params, expected) {
  validateExpectedCount(expected); statements.push({ sql, params }, stateGuard('changes()=?', [expected]));
}
function validateExpectedCount(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new CleanupPlanError('invalid_plan', 'Expected-change count is not a nonnegative safe integer.');
}
function deleteIds(statements, table, values, guardLabel = true) {
  if (!isTable(table) || PRIMARY_KEYS[table].length !== 1 || PRIMARY_KEYS[table][0] !== 'id') throw new CleanupPlanError('invalid_plan', 'Unsafe table requested for ID deletion.');
  const validated = ids(values.map(id => uuid(id, `${table} plan ID`)));
  void guardLabel;
  for (const batch of chunks(validated, MAX_PARAMS_PER_ID)) mutation(statements, `DELETE FROM ${table} WHERE id IN (${placeholders(batch)})`, batch, batch.length);
}
function compositeDelete(statements, table, rows, left) {
  for (const batch of chunks(rows, MAX_COMPOSITE_PAIRS)) {
    const params = [];
    for (const row of batch) params.push(uuid(row[left], `${table}.${left}`), uuid(row.user_id, `${table}.user_id`));
    const pairs = batch.map(() => '(?,?)').join(',');
    mutation(statements, `DELETE FROM ${table} WHERE (${left},user_id) IN (${pairs})`, params, batch.length);
  }
}
function updateNullReviewer(statements, table, values) {
  for (const batch of chunks(ids(values), MAX_PARAMS_PER_ID)) {
    mutation(statements, `UPDATE ${table} SET reviewed_by=NULL WHERE id IN (${placeholders(batch)}) AND reviewed_by IS NOT NULL`, batch, batch.length);
  }
}
function sameRawShapeCondition(table, keys, expected) {
  const cols = SHAPES[table];
  const concat = cols.map(column => column === 'byte_length' ? 'quote(length(bytes))' : `quote("${column}")`).join("||char(31)||");
  const filter = keys.length ? ` WHERE ${PRIMARY_KEYS[table][0]} IN (${placeholders(keys)})` : '';
  return { condition: `COALESCE((SELECT group_concat(entry,char(30)) FROM (SELECT ${concat} AS entry FROM ${table}${filter} ORDER BY ${PRIMARY_KEYS[table].join(',')})),'')=?`, params: [...keys, expected] };
}
function sameRawRowsCondition(table, rows) {
  const keys = rows.map(row => uuid(row[PRIMARY_KEYS[table][0]], `${table} preservation ID`));
  const definitions = COLUMNS[table];
  const columns = definitions.map(c => c.name);
  const concat = definitions.map(column => column.type === 'REAL'
    ? `quote(CAST("${column.name}" AS NUMERIC))` : `quote("${column.name}")`).join("||char(31)||");
  const expected = sortedRows(table, rows).map(row => definitions.map(column => {
    const value = row[column.name];
    // REAL affinity serializes integral values as e.g. 585.0, unlike JS String().
    if (column.type === 'REAL' && typeof value === 'number' && Number.isInteger(value) && Math.abs(value) < 1e21) return `${value}.0`;
    return quoteLiteral(value);
  }).join('\x1f')).join('\x1e');
  return { condition: `COALESCE((SELECT group_concat(entry,char(30)) FROM (SELECT ${concat} AS entry FROM ${table} WHERE ${PRIMARY_KEYS[table][0]} IN (${placeholders(keys)}) ORDER BY ${PRIMARY_KEYS[table].join(',')})),'')=?`, params: [...keys, expected] };
}

/** Build all prepared SQL/params for exactly one D1Database.batch() invocation. */
export function buildAtomicStatements(plan) {
  const internal = plan?.[INTERNAL];
  if (!internal || plan.version !== 1 || typeof plan.work !== 'boolean') throw new CleanupPlanError('invalid_plan', 'Use the unmodified plan returned by discoverPlan in this process.');
  if (plan.noOp !== !plan.work) throw new CleanupPlanError('invalid_plan', 'Plan no-op state is inconsistent.');
  if (!plan.noOp && plan.fixtureUserIds.length !== 3) throw new CleanupPlanError('invalid_plan', 'Exactly three fixture users are required.');
  if (plan.noOp) return [];
  const statements = [];

  // Complete relational-shape guard catches inserts/deletes/relinking/metadata and
  // operational changes. It has no PRAGMA, TEMP table, CTE, or non-D1 extension.
  for (const table of Object.keys(SHAPES).sort()) {
    const current = sameRawShapeCondition(table, [], internal.shapes[table]);
    statements.push(stateGuard(current.condition, current.params));
  }
  // Exact raw fixture/reference snapshots additionally protect bodies, profile
  // fields, hashes, timestamps, and other columns intentionally omitted above.
  // These raw values live only in a non-enumerable in-process symbol and binds,
  // never in the public report/manifest returned by this module.
  for (const [table, rows] of Object.entries(internal.preserved)) {
    if (table === 'media_blobs' || !Object.hasOwn(COLUMNS, table) || !rows.length) continue;
    // Use original pre-state rows, not the intentional post-state derivatives.
    const keys = rows.map(row => row[PRIMARY_KEYS[table][0]]);
    const originals = sortedRows(table, internal.data[table].filter(row => keys.includes(row[PRIMARY_KEYS[table][0]])));
    for (const chunk of chunks(originals, MAX_PARAMS_PER_ID)) {
      const comparison = sameRawRowsCondition(table, chunk);
      statements.push(stateGuard(comparison.condition, comparison.params));
    }
  }
  const triggerGuard = stateGuard("EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='revoke_refresh_on_credential_rotation' AND tbl_name='users')");
  statements.push(triggerGuard);

  const s = plan.scope;
  deleteIds(statements, 'notifications', s.notificationIds);
  deleteIds(statements, 'moderation_logs', s.moderationLogIds);
  deleteIds(statements, 'reports', s.reportIds);
  updateNullReviewer(statements, 'reports', plan.derivedChanges.reviewerReportIds);
  updateNullReviewer(statements, 'verification_requests', plan.derivedChanges.reviewerVerificationIds);
  compositeDelete(statements, 'post_reactions', s.reactionKeys, 'post_id');
  compositeDelete(statements, 'debate_reply_upvotes', s.upvoteKeys, 'reply_id');
  for (const batch of chunks(plan.derivedChanges.recountReplyIds, MAX_PARAMS_PER_ID)) {
    mutation(statements, `UPDATE debate_replies SET upvote_count=(SELECT count(*) FROM debate_reply_upvotes v WHERE v.reply_id=debate_replies.id) WHERE id IN (${placeholders(batch)})`, batch, batch.length);
  }
  // Scoped descendants are included and removed leaf-first, so no preserved
  // fixture-authored reply/comment is silently cascaded away by this module.
  for (const level of internal.commentLevels) deleteIds(statements, 'comments', level);
  for (const level of internal.replyLevels) deleteIds(statements, 'debate_replies', level);
  deleteIds(statements, 'posts', s.postIds);
  deleteIds(statements, 'debates', s.debateIds);
  deleteIds(statements, 'verification_requests', s.verificationRequestIds);
  deleteIds(statements, 'announcements', s.announcementIds);
  deleteIds(statements, 'events', s.eventIds);
  deleteIds(statements, 'organization_members', s.membershipIds);
  deleteIds(statements, 'media_files', s.mediaIds);
  statements.push(stateGuard('(SELECT used_bytes FROM media_storage WHERE id=1)=?', [plan.media.expectedBytes]));
  deleteIds(statements, 'organizations', s.organizationIds);

  deleteIds(statements, 'auth_tokens', s.authTokenIds);
  deleteIds(statements, 'refresh_tokens', s.refreshTokenIds);
  deleteIds(statements, 'fcm_tokens', s.deviceTokenIds);
  deleteIds(statements, 'auth_tokens', plan.fixtureSessions.authTokenIds);
  deleteIds(statements, 'refresh_tokens', plan.fixtureSessions.refreshTokenIds);
  deleteIds(statements, 'fcm_tokens', plan.fixtureSessions.deviceTokenIds);

  const versions = fixtureIdList.map(id => {
    const value = plan.fixtureSessionVersions[id];
    if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER) throw new CleanupPlanError('invalid_plan', 'Fixture session version is invalid.');
    return value;
  });
  const sql = `UPDATE users SET session_version=session_version+1 WHERE id IN (${placeholders(fixtureIdList)}) AND (${fixtureIdList.map(() => '(id=? AND session_version=?)').join(' OR ')})`;
  const params = [...fixtureIdList, ...fixtureIdList.flatMap((id, i) => [id, versions[i]])];
  mutation(statements, sql, params, 3);
  deleteIds(statements, 'users', s.userIds);
  if (plan.derivedChanges.rateLimitCount) mutation(statements, 'DELETE FROM rate_limits', [], plan.derivedChanges.rateLimitCount);
  if (plan.derivedChanges.resetHeadroom) mutation(statements, 'UPDATE upload_headroom SET observed_size=0,reserved_bytes=0,measured_at=NULL WHERE id=1', [], 1);
  return statements;
}

function rowDifference(expected, actual) {
  const left = stableRows(expected).map(rowDigest), right = stableRows(actual).map(rowDigest);
  return left.length !== right.length || left.some((value, i) => value !== right[i]);
}

/** Re-discover and verify all clean invariants; optionally compare preservation
 * with the exact pre-mutation plan. This function never repairs state or writes. */
export async function verifyCleanState(db, expectedPlan) {
  const current = await discoverPlan(db);
  const failures = [];
  if (current.work) failures.push(...Object.entries(current.scope).filter(([, value]) => value.length).map(([key, value]) => `${key}:${value.length}`));
  if (current.derivedChanges.rateLimitCount) failures.push('rate_limits');
  if (current.derivedChanges.resetHeadroom) failures.push('upload_headroom');
  if (Object.values(current.fixtureSessions).some(values => values.length)) failures.push('fixture_sessions');
  if (expectedPlan) {
    const before = expectedPlan[INTERNAL], after = current[INTERNAL];
    if (!before || expectedPlan.version !== 1) throw new CleanupPlanError('invalid_plan', 'Preservation comparison requires the original discoverPlan result.');
    for (const [table, rows] of Object.entries(before.preserved)) {
      if (rowDifference(rows, after.preserved[table] ?? [])) failures.push(`preservation:${table}`);
    }
    if (current.media.currentBytes !== expectedPlan.media.expectedBytes) failures.push('media_bytes');
    for (const [table, count] of Object.entries(expectedPlan.tableCounts.expectedPost)) {
      if (current.tableCounts.pre[table] !== count) failures.push(`table_count:${table}`);
    }
    for (const id of fixtureIdList) {
      const wanted = expectedPlan.fixtureSessionVersions[id] + (expectedPlan.work ? 1 : 0);
      if (current.fixtureSessionVersions[id] !== wanted) failures.push(`session_version:${id}`);
    }
  }
  return {
    clean: failures.length === 0, noOp: current.noOp, failures,
    userCount: current.fixtureUserIds.length + current.scope.userIds.length,
    tableCounts: { ...current.tableCounts.pre },
    media: { bytes: current.media.currentBytes, retainedCount: current.media.retainIds.length },
    fixtureSessionVersions: { ...current.fixtureSessionVersions },
    preservation: current.preservation,
  };
}
