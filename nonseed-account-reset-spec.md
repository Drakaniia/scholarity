# Non-Seeded Account Reset and Debug Workflow Specification

## Status and purpose

- **Status:** Proposed after codebase research and four structured requirement-interview rounds.
- **Date:** 2026-11-28.
- **Implementation status:** No implementation, deployment, hosted cleanup, or password reset has been performed as part of this specification task.
- **Purpose:** Define a safe, unattended, repeatable way to delete every non-fixture Scholarity account and its associated data while preserving the intended demonstration accounts and their current content.
- **Motivation:** The hosted account `2401115560@student.buksu.edu.ph` was created by an older random-token flow, cannot authenticate with the current password system, and should be removed with the other non-fixture accounts rather than repaired or assigned a replacement password.

## Required outcome

After one successful hosted reset:

1. Exactly the three explicitly preserved fixture users remain.
2. Every other user, including `2401115560@student.buksu.edu.ph`, is gone.
3. Content, credentials, sessions, uploads, and other dependent activity belonging solely to deleted users are gone.
4. Seeded users retain their identities, password hashes, roles, profile data, and current user-generated activity.
5. Seeded users are signed out on all devices, without changing their passwords.
6. Empty non-fixture organizations are removed, with the exceptions needed to retain fixture content and seeded activity.
7. Authentication rate limits and stale upload reservations no longer interfere with debugging.
8. Actual password registration and sign-in are verified automatically using a synthetic temporary account. That test account is removed before the run is declared successful.
9. The operation produces a detailed, pseudonymous audit report and a recoverable hosted backup without requiring terminal input or exposing secrets.
10. A later run against an already-clean target exits successfully without writing anything or creating another backup.

## Confirmed product decisions

These decisions came directly from the interview answers and must not be silently changed during implementation:

- **Environments:** Support the hosted Worker D1 and local Worker D1. Do not include the separate native/Express PostgreSQL database.
- **Repeatability:** Implement a reusable CLI command and run it once against the hosted environment after it passes prerequisite checks. This is not a scheduled recurring account-deletion job.
- **Non-seed content:** Delete it along with the non-seed accounts. Do not reassign ordinary deleted-user posts or other content to the fixture organizer.
- **Empty organizations:** Delete empty non-fixture organizations. Preserve the stable fixture organization and any non-fixture organization still needed by retained seeded membership or activity.
- **Recovery:** Capture both a D1 Time Travel bookmark and a full SQL export before a hosted mutation.
- **Unexpected state:** Fail closed on any target, schema, fixture, backup, or safety discrepancy. Do not proceed with warnings and do not permit a prompt-based override of a failed safety check.
- **Concurrent writes:** A brief hosted maintenance window is permitted. Pause signups, other user writes, and scheduled writes during the reset, then restore prior operation.
- **Seeded activity:** Preserve current seeded content and edits. Do not reset sample records to their original timestamps or remove additional activity created by a fixture account.
- **Seeded authentication:** Preserve password hashes but revoke sessions.
- **Verification:** Perform full automated verification, including database invariants, Worker tests, app health, and a synthetic signup/login check.
- **Hosted SQL export retention:** Store it privately outside the repository and automatically delete it 24 hours after successful verification.
- **Transient state:** Clear login/signup and other authentication/debug rate-limit buckets and stale upload reservations. Retain correct storage accounting.
- **Clean rerun behavior:** If the database already has exactly the requested clean state, exit successfully without writing, backing up, revoking sessions again, or scheduling backup deletion.
- **Audit report:** Include scoped user UUIDs and detailed table/count information, but exclude email addresses, credential hashes, raw session tokens, and content bodies.

## Existing implementation context

### Current hosted service and database

The existing configuration identifies the relevant environment as follows:

- Worker API service: `scholarity-api-demo`.
- Student and admin frontends call that service through private service bindings; their `/api/*` requests are forwarded to it.
- API binding: `DEMO_DB`.
- D1 database name: `scholarity-demo`.
- Hosted database UUID: `b7ef8fdd-4288-4c54-9782-9fa3f5fd734c`.
- Current API mode: `APP_ENV=demo`, `DEMO_AUTH_MODE=seeded`, `DEMO_OPEN_SIGNUP=true`.
- Current Worker uses `nodejs_compat` and password authentication; `DEMO_CREDENTIALS` is no longer configured.
- Public signup currently does not require email ownership verification or email delivery.
- The account rows and their sessions are in `users` and `refresh_tokens`; access tokens also depend on `users.session_version`.

Relevant files:

- `apps/worker/wrangler.jsonc`
- `apps/worker/src/auth.ts`
- `apps/worker/src/password.ts`
- `apps/worker/src/db.ts`
- `apps/worker/src/index.ts`
- `apps/worker/src/env.ts`
- `apps/worker/scripts/demo-seed.mjs`
- `apps/worker/scripts/password-admin.test.mjs`
- `apps/worker/migrations/0001_schema.sql`
- `apps/worker/migrations/0002_media_budget.sql`
- `apps/worker/migrations/0003_revoke_rotated_credentials.sql`

### Exact fixture allow-list

Use the canonical exported `accounts` list in `apps/worker/scripts/demo-seed.mjs` as the source of truth. Do not infer fixture status from a role, an email domain, a name, or a broad pattern.

The complete allow-list is:

- UUID `bca28145-2d60-40a5-8f03-187335c29a01`, `organizer@scholarity.invalid`, **Demo Organizer**, role `admin`.
- UUID `bca28145-2d60-40a5-8f03-187335c29a02`, `student.one@scholarity.invalid`, **Demo Student One**, role `student`.
- UUID `bca28145-2d60-40a5-8f03-187335c29a03`, `student.two@scholarity.invalid`, **Demo Student Two**, role `student`.

Before mutation, verify that all three UUID/email pairs exist exactly once, have the expected roles, and do not have conflicting fixture claims. Compare case-sensitively where canonical identity equality is required. Abort on a missing row, duplicate identity, fixture UUID/email collision with another row, or altered fixture role.

Every user whose `id` is not in this UUID allow-list is a deletion candidate, regardless of role, account status, verification status, email case, or credential format. Do not exclude suspended users, admins, alumni, organization representatives, or legacy random-token users from deletion.

### Stable fixture content

The seed SQL supplies these stable IDs and relationships:

- `Demo Campus Guild`, UUID `de06ccbd-5201-417d-8a29-c7963eae1010`.
- Two campus locations, UUIDs `de06ccbd-5201-417d-8a29-c7963eae1020` and `de06ccbd-5201-417d-8a29-c7963eae1021`.
- Four `university_information` records, UUIDs `de06ccbd-5201-417d-8a29-c7963eae1030` through `...1033`.
- One announcement, UUID `de06ccbd-5201-417d-8a29-c7963eae1040`.
- Two events, UUIDs `de06ccbd-5201-417d-8a29-c7963eae1050` and `de06ccbd-5201-417d-8a29-c7963eae1051`.
- One post, UUID `de06ccbd-5201-417d-8a29-c7963eae1060`.
- One debate, UUID `de06ccbd-5201-417d-8a29-c7963eae1070`.

Do not automatically reseed or overwrite these records on an ordinary cleanup. Their current text, status, edits, schedule, author associations, and valid attachments must survive. Stable IDs protect fixture content from deletion; they are not an authorization to reset it.

### Previous account problem and superseded repair approach

Investigation found that `2401115560@student.buksu.edu.ph` is an active non-fixture user with a `demo-token-v1` legacy credential, no refresh tokens, and `session_version=0`. It was created while the older hosted Worker had `DEMO_CREDENTIALS=random-token`. Current password verification rejects that legacy format.

The requested account reset therefore replaces the earlier idea of repairing or rotating that user's password. Do not create a temporary password for this account. The newly specified cleanup deletes it, allowing genuinely fresh registration through the current password flow.

## Command-line workflow

### Proposed interface

Add an explicitly named Worker maintenance script, for example:

- `pnpm --filter @scholarity/worker cleanup:users -- --local --dry-run`
- `pnpm --filter @scholarity/worker cleanup:users -- --local --apply`
- `pnpm --filter @scholarity/worker cleanup:users -- --remote --dry-run`
- `pnpm --filter @scholarity/worker cleanup:users -- --remote --apply`

Exact script and flag names may be refined during implementation, but these semantics are required:

- `--local` and `--remote` are mutually exclusive and one is mandatory.
- Read-only dry-run is the default when `--apply` is omitted.
- `--apply` must be an intentional command-line choice made by the operator or executing agent, not an interactive typed confirmation.
- A valid noninteractive invocation must not request an email, password, database UUID, confirmation phrase, or hidden prompt.
- The executing agent must supply the actual remote apply invocation after implementation, with the user needing no terminal interaction.
- Future interactive terminal use is optional; the command itself must work noninteractively.
- `--remote` must resolve only the reviewed `scholarity-demo` target and expected hosted UUID from the checked-in configuration and a separately reviewed expected-target allow-list. A config edit must not silently redirect deletion to an arbitrary database.
- `--local` must use an isolated local Worker D1 store. It must not fall back to the hosted database because a local store or local binding is missing.
- Unknown flags, mutually inconsistent flags, redirected execution that hides errors, CI without the correct target controls, and stale target configuration must fail before mutation.
- Re-running with the same inputs must either converge to the same desired state or return the confirmed no-op result described below.

No admin-web deletion button, public deletion endpoint, unchecked URL parameter, or unauthenticated maintenance route is needed or authorized by this specification.

### Modes and lifecycle

A dry-run performs only target validation, schema discovery, current-state inspection, dependency classification, and planned-count/pseudonymous-manifest reporting. It does not:

- deploy or change maintenance mode;
- create a backup;
- revoke fixture sessions;
- clear rate limits or reservations;
- create a synthetic hosted account;
- schedule backup deletion; or
- write application data.

An apply run has distinct preflight, maintenance, backup, transaction, verification, and restoration phases. Any phase that cannot satisfy its checks must stop with a nonzero exit status and a clear safe outcome.

## Safety architecture

### Target guard

Remote preflight must establish all of the following before pausing traffic or writing data:

1. Active Wrangler authentication has the expected access, without printing or copying its credentials into scripts, task arguments, reports, or chat.
2. The checked-in `demo` environment contains exactly the expected `DEMO_DB` binding named `scholarity-demo` with the expected hosted UUID.
3. The reviewed expected-target UUID also matches; the operation cannot be redirected by configuration alone.
4. The target reports the production D1 backend and usable Time Travel metadata.
5. All required migrations, including the storage triggers and `revoke_refresh_on_credential_rotation`, are present.
6. The current password-based Worker configuration is present; a legacy `DEMO_CREDENTIALS=random-token` configuration is rejected.
7. The schema contains every table and foreign key needed by this version of the cleanup. Unknown schema versions must abort for review rather than use best-effort deletion.
8. The three fixture rows satisfy the canonical identity and role checks.
9. The database remains the expected target when checked immediately before its transactional mutation.

Do not log the entire remote dataset, credential hashes, or account email addresses during this validation.

### Maintenance window and write exclusion

Add an internal maintenance configuration flag to the existing API Worker, such as `DEMO_MAINTENANCE`, with safe default `false`.

While true:

- Public signup/login, refresh/logout mutations, content writes, uploads, and administrative writes return a controlled maintenance response such as HTTP 503 with a short non-sensitive error code/message.
- Existing read-only pages may continue to work; the requested pause is for writes, not an unnecessary complete site shutdown.
- Scheduled handlers must skip report/notification/storage mutations during the same window so background work does not race the reset.
- Existing `/api/health` should remain available and make the maintenance state distinguishable for the automated runner.
- The direct operator maintenance process is the only writer permitted to perform the reset.

The apply process must:

1. Validate before changing the flag.
2. Enable maintenance and verify that a representative write is rejected while health responds.
3. Wait for in-flight writes to settle, record the pre-mutation bookmark, and perform the export.
4. Recheck target, fixture state, and write exclusion before applying the atomic cleanup.
5. Verify the final database state before restoring normal operation.
6. Restore only this operation's flag change. Detect and report another operator's concurrent configuration/version change rather than overwriting it blindly.
7. Restore access in a `finally` path after any post-backup failure, unless the target has become ambiguous; in that case, prioritize stopping and requesting operator review.
8. Verify normal health and the restored write behavior afterward.

The existing service bindings should carry this API-only configuration change to both frontends without a frontend rebuild. Confirm that fact rather than assuming a separate native app is configured by this operation.

If maintenance cannot be enabled, confirmed, or safely managed, stop before backup or deletion. Continue-on-error is not permitted. Existing demos may lose writes only during the explicitly approved brief maintenance interval.

### Backup and recovery

A hosted apply creates two independent recovery aids before mutation:

1. **D1 Time Travel bookmark:** Record its value, source timestamp, target identity, and retention constraints in the private run record. Cloudflare documents Time Travel as available on production D1 without manual enablement, with seven days on Workers Free and thirty days on Workers Paid. Preflight must check actual support rather than infer it from a Wrangler observation alone.
2. **Full SQL export:** Export both schema and data using the D1 export facility. Validate that the file is non-empty, readable, includes the schema and fixture identities, and is accompanied by an integrity checksum and byte count. An empty, partial, wrong-target, or inaccessible export aborts the reset.

Backup storage requirements:

- Use a platform-private application-data directory outside the Git checkout, built assets, and any web-served directory.
- Apply `0700`/owner-only permissions where meaningful; on Windows use the actual owner SID and explicit inherited ACL protection, following the safety pattern in `demo-seed.mjs`.
- Never write plaintext Cloudflare credentials, raw session tokens, application passwords, or JWT secrets into the backup directory, task definition, or report. The SQL-export password hashes remain sensitive despite being one-way hashes.
- Record which backup belongs to which target, timestamp, checksum, and cleanup report. Do not use only a human-readable timestamp for uniqueness; include an opaque run ID.
- Use a unique file per successful pre-mutation backup. Never overwrite an older backup.
- Schedule an unattended, one-shot deletion of the SQL export for 24 hours after successful hosted verification in the current user's Windows context. Verify that deletion scheduling works before beginning deletion. The task must target only that backup artifact and delete its schedule when complete.
- Do not leave a long-lived shell process sleeping for 24 hours. Do not claim the retention guarantee if the host-native scheduler could not be established.
- Do not automatically delete the backup when verification fails. Preserve it for diagnosis and clearly report its protected location and retention state.
- Do not introduce R2, paid storage, external databases, or third-party backup services.

D1 export blocks other database requests, which reinforces the need for the write freeze and a concise maintenance interval.

Time Travel is the primary whole-database rollback mechanism. Restoring it overwrites the target in place, so restoration is **not** an automatic side effect of a failed smoke test or an unattended post-reset action. A rollback requires a separate operator decision. A SQL restore is also destructive and must first be rehearsed with an isolated local/scratch database, with correct foreign-key ordering and migration handling. Merely possessing a `.sql` file must not be represented as proof that destructive restoration was exercised.

### Atomicity and fallback behavior

The actual data mutation must be one D1-backed transactional batch with prepared statements and scoped predicates. Cloudflare documents `D1Database::batch()` as sequential and all-or-nothing when a statement fails. Use an execution mechanism that preserves this behavior for both local and remote D1, and prove it with integration tests.

A sequence of independent `wrangler d1 execute` calls must not be mistaken for one transaction. If the selected script harness cannot supply and verify an atomic remote batch, stop before mutation. Do not fall back to a partially ordered collection of independent deletes, disabled foreign keys, or a best-effort cleanup.

The transaction must derive its work from the same precomputed scoped-ID manifest used in the report and have expected-change predicates. Add a guard that detects a changed/final-scoped state between preview and mutation. If that check fails, the complete batch rolls back.

On any mutation error:

- Preserve the exact original database state as verified through the rollback test.
- Restore normal writes if the target and deployed version are unambiguous.
- Preserve the backup.
- Report the failing phase and no-success status without sensitive SQL parameter values.
- Do not claim accounts were deleted or the app was repaired.

## Data deletion and preservation model

### Scope discovery

Before deletion, create a pseudonymous manifest from database identifiers, not user-provided names or emails. It must capture:

- Non-fixture user UUIDs and total count.
- Non-fixture user role/status/credential-format aggregates, not individual credentials or email addresses.
- Scoped post, comment, reaction, debate, reply, upvote, announcement, event, verification, notification, report, moderation-log, membership, media, session/token, and device-registration UUIDs/counts.
- Organizations that would become empty and their disposition.
- Fixture-owned content whose attachments must survive even when another user uploaded them.
- Existing fixture refresh tokens to revoke and the session-version change needed to invalidate issued access tokens.
- Current rate-limit buckets and upload reservations.
- A pre-change checksum/snapshot of preserved fixture user and stable fixture content rows for final comparison.

The manifest contains user UUIDs and record counts, but not raw email addresses or password hashes. Content bodies are unnecessary for the cleanup report.

### User-owned content

Delete content authored or owned by non-fixture users, including:

- `announcements` and `events` they authored.
- `posts` they authored, including dependent reactions and comments.
- `comments` they authored on both deleted and retained posts.
- `debates` they created, including dependent replies and upvotes.
- `debate_replies` they authored on both deleted and retained debates.
- `post_reactions` and `debate_reply_upvotes` attributable to deleted users, including reactions on retained fixture content.
- `verification_requests` they submitted, together with documents that are not required by a surviving request.
- `organization_members` rows tied to deleted users.
- `auth_tokens`, `refresh_tokens`, and `fcm_tokens` tied to deleted users.
- `notifications` delivered to deleted users, plus notifications on other users' records whose referenced subject was deleted.
- Other user-linked records identified by schema discovery and this manifest.

Use the existing foreign-key cascade behavior where it is deliberate and verified, but make essential media, unbound report/audit references, and residual-state cleanup explicit. Do not depend on a user deletion alone to perform the whole workflow.

### Reports and moderation audit records

`reports.reporter_id` is user-linked, but its `target_type` and polymorphic `target_id` are not ordinary target foreign keys. Explicitly delete reports:

- filed by a deleted user; or
- targeting a deleted post, comment, or debate reply.

Do not delete a retained fixture user's report merely because its reviewer was deleted; apply the intended schema nullability and verify that the report still resolves safely.

`moderation_logs` requires special handling because it is an append-only audit table in normal application operation and may have a nullable reviewer/moderator. Explicitly remove entries concerning deleted users, deleted content, and deleted verification requests. Include identifiers in `target_id` and the known metadata references such as `userId` and `subjectUserId` when constructing the scoped manifest.

Preserve unrelated audit entries belonging only to retained seeded activity. If a future or unexpected log format references deleted data in a new way that this implementation cannot safely identify, abort for review. Do not delete the entire audit table as a shortcut; do not leave stale references that make fixture moderation screens fail.

### Organizations and reference content

After removing non-fixture memberships, delete each organization that:

- is not the stable `Demo Campus Guild`; and
- has no remaining members; and
- is not required by a surviving fixture/seeded announcement, event, verification request, or other supported reference.

If a non-fixture organization still has a retained fixture member or required surviving association, preserve it and its remaining valid membership/content relationships. This takes precedence over the empty-non-fixture disposal rule.

Preserve `roles`, schema/system singleton rows, campus locations, and university-information records. Only apply organization cleanup logic to organizations; never infer that an information page or map location is user content because it happened to change during the demo.

### Media and storage accounting

A plain user deletion only nulls `media_files.uploader_id`; it does not delete the uploaded data. The cleanup must explicitly reconcile media:

- Delete media owned by deleted users when it is solely associated with deleted content, deleted profiles, or deleted verification requests.
- Delete protected verification documents belonging to deleted users, even though the older scheduled cleanup only considers certain public files.
- Retain a media object if a surviving fixture/seeded profile, avatar, post, announcement, event, organization, location, or verification request still references it. This exception is necessary to honor the decision to preserve current seeded activity.
- For retained shared media, the required foreign-key nulling of the deleted uploader is acceptable. The blob must remain intact and accessible according to existing content visibility rules.
- Remove genuinely orphaned, unreferenced media left by an older partial deletion only after verifying no surviving record uses it.
- Delete `media_blobs` through their owning `media_files` records so the existing storage-count trigger updates `media_storage.used_bytes`.
- Verify after deletion that `media_storage.used_bytes` equals the actual retained blob-byte sum. Do not reset the counter to zero if valid fixture uploads remain.
- Keep the storage-budget size limits and invariants intact. Do not use this cleanup to raise the configured storage allowance or the physical D1 budget.

### Seeded users and sessions

For each of the three fixture users, preserve:

- UUID, email, role, display name, profile fields, verification and account status;
- exact password-hash bytes;
- `created_at` and ordinary profile `updated_at`; and
- currently retained content and references.

To sign them out everywhere:

1. Increment each fixture user's `session_version` during the transaction when there is reset/session work to perform. The existing access-token lookup compares token session versions with the user row, so this invalidates already issued access tokens.
2. Let the `revoke_refresh_on_credential_rotation` trigger revoke unrevoked fixture refresh tokens. Verify the trigger still exists before starting.
3. Remove fixture refresh-token and other auth/device-token records as part of the clean debugging state, since they are sessions rather than preserved user content.
4. Verify there are no remaining active fixture sessions. Password hashes must compare equal to the pre-run snapshot, and password login must not have been rewritten with a generated password.

Do not reset fixture `session_version` to zero on every run; doing so could accidentally accept stale versions or break the monotonic revocation model. Increment only when actual cleanup/session work is required.

### Transient debugging state

After user writes and scheduled writes are excluded:

- Delete authentication/debugging `rate_limits` buckets so sign-in and registration testing is not blocked by prior attempts. The scope is the transient rate-limit store, not unrelated user content.
- Reset stale `upload_headroom` reservation data (`reserved_bytes=0`; clear observation/timestamp fields as appropriate) only after confirming no old upload can still be in flight.
- Preserve the `upload_headroom` and `media_storage` singleton rows and their constraints.
- Do not delete arbitrary settings, schema migrations, read-only reference data, or valid media accounting.

### Desired clean-state predicate

The no-op check must test the actual desired state, not merely `COUNT(non_fixture_users)=0`. It must confirm:

- Exactly the three validated fixture users exist.
- No scoped non-fixture users or their dependent records exist.
- No obsolete reports/audit references or disallowed empty organizations remain.
- No active fixture auth sessions or fixture auth tokens/device registrations remain to revoke.
- No rate-limit buckets or stale upload reservations exist to reset.
- Media references and storage accounting are valid.
- No other reset-relevant discrepancy exists.

If all conditions are already true, return a successful read-only no-op before creating a backup. A non-user discrepancy that requires maintenance still constitutes work, but an unexpected schema discrepancy remains a blocking error rather than a silent repair opportunity.

## Proposed implementation units

The implementation should remain an operator-only maintenance feature unless later requirements change it.

Suggested units:

1. **`apps/worker/scripts/cleanup-nonseed-users.mjs`** — argument validation, target/model validation, scoped discovery, backup orchestration, atomic apply, verification, reporting, and exit codes.
2. **`apps/worker/scripts/cleanup-nonseed-users.test.mjs`** — local realistic graph, retention, no-op, rollback, safety, and target-guard tests.
3. **A small pure SQL/plan module** — builds transaction statements from validated fixture IDs and scoped UUIDs using prepared parameters. Keep it testable with `node:sqlite` and existing migrations.
4. **`apps/worker/src/env.ts` and `apps/worker/src/index.ts`** — maintenance configuration and write/scheduled-operation gating, with focused tests.
5. **`apps/worker/package.json`** — one reusable cleanup command with local/remote and dry-run/apply semantics.
6. **`apps/worker/README.md`** — unattended invocation, clean-state guarantees, protected-backup behavior, recovery instructions, and a warning not to repurpose the command against another database.
7. **Ignore/security rules as needed** — ensure local maintenance artifacts cannot be committed or web-served. Prefer storing them outside the repository rather than relying only on `.gitignore`.

Reuse the existing target-validation patterns in `demo-seed.mjs`, the existing password/session design, and the current tested migrations. Preserve all existing uncommitted user work and do not include unrelated frontend or native changes.

## Failure handling and observability

Use clear phases and nonzero failure statuses. At minimum distinguish:

- invalid invocation;
- target mismatch;
- unavailable/missing migration or schema support;
- fixture-identity/role integrity failure;
- maintenance acquisition failure;
- Time Travel or SQL-export failure;
- protected-backup/scheduling failure;
- concurrent-manifest mismatch;
- atomic-cleanup failure;
- postcondition failure;
- smoke-test failure; and
- failure restoring normal operation.

Console output should show the target name/UUID, local versus remote, mode, phase, scoped counts, backup/report names, and final result. It must not display passwords, hashes, tokens, cookies, certificate material, full user rows, or scoped email addresses.

Retain a pseudonymous machine-readable run report containing:

- run ID, phase timings, environment, target identity, and implementation version;
- pre/post table counts and scoped deletion counts;
- scoped non-fixture user UUIDs only;
- fixture integrity/session comparisons;
- organization disposition reasons by UUID;
- media retain/delete/orphan counts and storage-byte reconciliation;
- backup path, checksum, timestamp, Time Travel reference, and scheduled expiry state;
- maintenance and restoration outcomes;
- postcondition and smoke-test results; and
- any non-sensitive error phase.

Do not include raw reports, moderation reasons, verification document contents, email addresses, credential hashes, or other unnecessary personal data. Longer diagnostic logs are not a license to store sensitive content.

## Automated test requirements

### Unit and local integration coverage

Use the existing migration set and synthetic values only. Add focused fixtures for:

1. **Ordinary deletion:** Multiple non-fixture roles, suspended states, and credential formats are removed; all three fixture users survive exactly.
2. **Fixture preservation:** Current seeded posts, edits, profiles, announcements, events, and password hashes remain byte-for-byte equal; stable fixture content is not reseeded or retimestamped.
3. **Cross-linked content:** Non-fixture comments and reactions on seeded content are removed; seeded comments/reactions on deleted non-fixture content disappear with their parents.
4. **Reports and notifications:** All reporter-side and deleted-target references are removed without deleting unrelated fixture history.
5. **Moderation metadata:** `userId`, `subjectUserId`, target-ID, and nullable-reviewer cases are sanitized correctly without deleting unrelated seeded logs.
6. **Verification media:** A deleted user's protected PDF/image and blob are deleted and storage accounting decreases exactly.
7. **Shared media:** A file uploaded by a deleted user but referenced by surviving seeded content remains usable with its blob intact.
8. **Organization behavior:** Empty non-fixture organizations are removed; the fixture guild and organizations with surviving fixture associations are retained.
9. **Fixture session invalidation:** Fixture password hashes remain fixed; session versions increment once; previously valid access/refresh tokens are rejected.
10. **Operational reset:** Rate limits and stale reservations are cleared; real media-byte accounting remains correct.
11. **Idempotency/no-op:** Applying twice yields the same final clean state. A completely clean run creates no backup, schedules no expiry task, increments no fixture session version, and updates no timestamps.
12. **Rollback:** Inject a mid-batch failure and byte-compare all original tables afterward to prove that no partial deletion or session rotation happened.
13. **Target failures:** Wrong UUID/name/mode, local fallback to remote, changed preview ID, unknown migrations, missing fixture, identity/role collision, and unsupported schema all abort before writes.
14. **Backup failures:** Export failure, missing Time Travel metadata, unsafe backup ACL, invalid/empty export, and missing expiry-schedule guarantee all abort a hosted apply before deletion.
15. **Maintenance handling:** Reads that are intended to remain public behave as documented, all writes are blocked during maintenance, scheduled writes are skipped, and normal settings are restored afterward.
16. **Report redaction:** The pseudonymous report includes useful UUID/count diagnostics but no emails, credential hashes, raw tokens, or content bodies.

### Target-runtime rehearsal

Before using `--remote --apply`:

- Run the complete Worker test suite and type checking.
- Re-run the cleanup tests against a real local Worker D1 store, not only `node:sqlite`, so D1 foreign-key/trigger behavior and statement limits are exercised.
- Rehearse on the isolated local store after creating synthetic accounts and cross-linked data through the actual Worker APIs.
- Confirm actual atomic rollback for the chosen D1 remote execution mechanism before enabling hosted mutation.
- Confirm that maintenance API deployment preserves all existing secrets/binds and invokes no paid resources.
- Check the final command has no actual interactive input requirement.

### Hosted acceptance and original-bug regression check

After the hosted reset and before restoring unrestricted use:

1. Assert exactly three non-orphaned fixture users and the promised final database invariants.
2. Confirm original seeded IDs, roles, hashes, stable content IDs, and current seeded activity survived.
3. Confirm zero active fixture sessions and no non-fixture account remains, including the previously failing email.
4. Check `/api/health` and authenticated authorization behavior with synthetic local test credentials; do not demand a hosted fixture password that is not available to the automation.
5. Through the actual hosted API, register a unique synthetic account using a reserved non-deliverable test domain such as `example.invalid`, a generated strong password, and a synthetic display name.
6. Assert the registration response is HTTP 201 and includes an access token, refresh token, and valid user profile.
7. Assert sign-in with that password succeeds, `/auth/me` works, refresh rotates correctly, and reuse of the old refresh token is rejected.
8. Delete that temporary smoke account and all its test artifacts through the guarded cleanup path before the run is marked successful. Do not leave it for a future local reset or retain it as an undocumented fourth account.
9. Re-run the final database assertions so the hosted result again contains exactly the three fixture users.
10. Confirm duplicate signup behavior is now intentional and that the original failure's legacy credential mode was not reintroduced.
11. Restore normal signup/write configuration, verify API health and registration availability, and close the maintenance interval.
12. Save final pseudonymous results and schedule the successful run's SQL-export deletion for 24 hours later.

The synthetic account must never use a real student identity, an existing user's email, or the reserved system fixture address that registration explicitly rejects.

## Acceptance checklist

The implementation and one execution are complete only when all applicable statements are true:

- [ ] Both local and hosted D1 commands support unattended, guarded execution.
- [ ] No interactive prompt is needed for the one requested remote apply.
- [ ] Dry-run is read-only and exposes no prohibited sensitive fields.
- [ ] Wrong or changed targets, unexpected schemas, and fixture anomalies abort before writes.
- [ ] Hosted backup and Time Travel reference were validated before mutation.
- [ ] Backup storage is private and its 24-hour successful-run deletion scheduling was verified.
- [ ] Writes and scheduled activity were excluded while the cleanup ran.
- [ ] Atomic rollback is proven; no endpoint exposes this capability to an ordinary user.
- [ ] Exactly the three explicit fixture users remain.
- [ ] All non-fixture users and their solely owned activity are removed.
- [ ] Current seeded content, profile attributes, and password hashes remain unchanged.
- [ ] Fixture access and refresh sessions are invalidated.
- [ ] Empty non-fixture organizations and obsolete user-linked references are removed.
- [ ] Shared seeded media remains intact; deleted and orphaned media storage accounting is correct.
- [ ] Debug rate limits and stale reservations are reset.
- [ ] The run report is detailed, useful, and pseudonymous.
- [ ] A clean rerun produces a successful read-only no-op.
- [ ] Synthetic hosted registration/login/refresh works, and the smoke account is removed.
- [ ] Normal hosted operation is restored and configuration is verified.
- [ ] Worker regression tests and type checking pass.
- [ ] Documentation describes use, guarantees, limits, backup retention, and operator-approved rollback.

## Explicit non-goals and constraints

- Do not change or reset seeded passwords as part of account deletion.
- Do not recover or expose any current or legacy password.
- Do not create a new permanent user, seeded account, or temporary hosted password for the previously failing account.
- Do not modify the native PostgreSQL database.
- Do not reset all site content, locations, university information, roles, or schema migrations.
- Do not erase current seeded content merely to make timestamps look new.
- Do not leave a public member/admin deletion function or an automatic recurring deletion schedule.
- Do not store secrets in commands, environment files, SQL literals, source control, report artifacts, browser URLs, or chat.
- Do not add external services, paid resources, or a generic remote SQL execution endpoint.
- Do not claim that keeping only three user rows is sufficient; dependency cleanup, media cleanup, session revocation, verification, and operational-state reset are all part of the requested fix.
- Do not include unrelated UI, application branding, or frontend design changes.

## Implementation order recommended by this specification

1. Add the pure cleanup planner and comprehensive local tests, including rollback and scoped preservation.
2. Add maintenance mode and test request/scheduled-write gating without changing public behavior when false.
3. Add the unattended target/backup/report orchestration and prove local dry-run/no-op behavior.
4. Rehearse the complete maintenance/export/cleanup/restore lifecycle against isolated Worker D1 and the target runtime mechanism.
5. Validate the hosted target and perform a read-only dry-run; inspect only the pseudonymous summary for expected scope.
6. After all preconditions pass, execute the single unattended hosted apply and complete the synthetic authentication regression check.
7. Verify restored operation and document actual results without private user information.

This document defines the requested design only. The code changes and remote execution described above remain to be performed in a subsequent authorized implementation run.

## References

- Project fixture accounts and target validation: `apps/worker/scripts/demo-seed.mjs`.
- Database relationships and cascades: `apps/worker/migrations/0001_schema.sql`.
- Media storage triggers: `apps/worker/migrations/0002_media_budget.sql`.
- Session-version revocation trigger: `apps/worker/migrations/0003_revoke_rotated_credentials.sql`.
- Current password/session implementation: `apps/worker/src/auth.ts` and `apps/worker/src/password.ts`.
- Project maintenance precedent: `apps/worker/scripts/password-admin.test.mjs` and `apps/worker/README.md`.
- [Cloudflare D1 `D1Database::batch()` transactional semantics](https://developers.cloudflare.com/d1/worker-api/d1-database/).
- [Cloudflare D1 import/export behavior and limitations](https://developers.cloudflare.com/d1/best-practices/import-export-data/).
- [Cloudflare D1 Time Travel and backup behavior](https://developers.cloudflare.com/d1/reference/time-travel/).
