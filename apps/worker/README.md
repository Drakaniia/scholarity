# Scholarity hosted password sign-in

Only synthetic accounts and files belong in this deployment. The API Worker is private to the two site Workers; their `/api/*` paths use a service binding. D1 holds both application data and media. The Express app remains available for local/native development and is not part of this deployment.

## Local rehearsal

Use Node 24+ and the workspace's pnpm. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @scholarity/worker migrate:local
pnpm --filter @scholarity/worker seed:demo --local
pnpm --filter @scholarity/worker typecheck
pnpm --filter @scholarity/worker test
pnpm --filter @scholarity/mobile-tauri build --mode demo
pnpm --filter @scholarity/admin-web build --mode demo
```

The seed prompts for a separate password for `organizer@scholarity.invalid`, `student.one@scholarity.invalid`, and `student.two@scholarity.invalid`. Store them privately. Rerunning the seed does not replace passwords on matching existing accounts.

Create `apps/worker/.dev.vars.demo` (gitignored) with `JWT_SECRET` set to a private random secret of at least 32 characters. Start the local Worker with `pnpm --filter @scholarity/worker dev --port 8787 --test-scheduled`. Start the student Vite server with `pnpm dev:mobile --mode demo` and the admin Vite server with `pnpm dev:admin --mode demo`. Browse to `/welcome` on the student server and `/` on the admin server. Local Vite forwards demo `/api` requests to port 8787. Wrangler's `GET /__scheduled?cron=*/15+*+*+*+*` endpoint is available only in local development with `--test-scheduled`.

## Set or reset one existing account's password

Use `password:set` for an existing account, including one created before password sign-in. It does **not** create an account, run seed fixtures, grant a role, or change verification or suspension status. Confirm the requester's identity and intended account before using organizer D1 access. Rehearse from `apps/worker` with `pnpm password:set --local`.

For the hosted database, first verify the database ID against Cloudflare and the named `demo` binding in `wrangler.jsonc`. The existing database must have migration `0003_revoke_rotated_credentials.sql` applied. In a private interactive terminal, run:

```sh
pnpm password:set --remote --expect-db YOUR_DEMO_UUID
```

Re-enter the UUID, enter the **existing email**, check the target email shown, then type `RESET`. At the two hidden prompts, enter the same new password (12–128 characters). Do not pass passwords in command arguments, environment variables, SQL, or chat. The script uses the Worker's password hasher locally. It changes only that account's password hash, session version, and modification timestamp. The session-version check invalidates old access tokens and the D1 trigger revokes outstanding refresh tokens in the same update. Wait for the confirmation before having the user sign in again. No new database, deployment, or change to `JWT_SECRET` is needed for a password reset on a password-enabled deployment.

## GitHub Actions: Worker CI and deployment

Pull requests typecheck and test the API against local workerd/D1, build the hosted sites, and dry-run all three Worker bundles without Cloudflare credentials. Pushes to `main` repeat those checks, apply pending demo D1 migrations, deploy the API before its two callers, and require `/api/health` to return healthy JSON through each public site. Mobile release tags are independent.

Before the first main deployment, configure repository Actions secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (scope the token to the target account with Workers Scripts Edit and D1 Edit). Set Actions variables `WORKERS_STUDENT_URL` and `WORKERS_ADMIN_URL` to the respective public HTTPS site origins, without `/api`. Keep `JWT_SECRET` on the API Worker itself. CI never seeds accounts or resets passwords.

## Cloudflare credentials and launch checks

For an initial launch only: configure the named `demo` binding for the intended Free D1 database `scholarity-demo`, apply migrations (`pnpm exec wrangler d1 migrations apply DEMO_DB --env demo --remote`), then initialize fixtures with `pnpm seed:demo --remote --expect-db YOUR_DEMO_UUID` from `apps/worker`. Both account commands require an explicit target and reject CI and redirected input/output. Configure `JWT_SECRET` through `pnpm exec wrangler secret put JWT_SECRET --env demo`; never put it in a static build.

With `DEMO_OPEN_SIGNUP` set to `"true"`, students register with their name, email and password and receive a session immediately. No email, sign-in code, or document review is needed to sign in or post. Registration grants no admin or organization privileges and does not certify ownership of the supplied email. Set `DEMO_OPEN_SIGNUP` to `"false"` and redeploy to close signup without deleting accounts.

Build both frontends in demo mode before bundling their Workers. Keep the API Worker off `workers.dev`. A Wrangler deploy `--dry-run` checks packaging only; it does not prove live routing, password hashing support, or CPU budgets. Do not enable paid services.

**Release gate:** Verify signup, sign-in, and organizer-set passwords in the target Workers runtime with the Worker's configured password KDF. Check runtime support for the full work factor; do not lower it to bypass a platform limit. Measure hosted Workers Free CPU (not wall time) for auth, realistic reads/writes, full-size images, and scheduled reminders. Keep observed invocations below 10 ms, with 8 ms as an operational target.

## Remove non-fixture accounts safely
`cleanup:users` is an operator-only, unattended reset for the Worker D1 deployment. It does not touch the Express/PostgreSQL database, publish a deletion endpoint, reseed or change fixture passwords, or reset reference content. The canonical fixture UUIDs come from `scripts/demo-seed.mjs`.
First rehearse against the isolated local store. It is separate from Wrangler's default store and never falls back to a remote binding:
```sh
pnpm --filter @scholarity/worker cleanup:users -- --local --dry-run
pnpm --filter @scholarity/worker cleanup:users -- --local --apply
pnpm --filter @scholarity/worker cleanup:users -- --remote --dry-run
pnpm --filter @scholarity/worker cleanup:users -- --remote --apply
```
Dry-run is the default and never writes application data, deploys, backs up, revokes sessions, schedules tasks, or creates accounts. `--apply` is the sole noninteractive confirmation. `--local-store ABSOLUTE_PATH` selects a different isolated rehearsal store. `--expect-db` may repeat the reviewed hosted UUID, but cannot redirect the reset: both configuration and a separate allow-list in the CLI must match `scholarity-demo` / `b7ef8fdd-4288-4c54-9782-9fa3f5fd734c`. Unknown flags, preview changes, old credential mode, missing migrations/triggers, schema differences, and identity/role collisions abort.

Remote apply deploys the API with `DEMO_MAINTENANCE=true`, waits until health identifies that state and writes are rejected, captures a D1 Time Travel bookmark, and exports schema plus data before one atomic D1 batch. Both frontend service bindings use the same API configuration; they do not need rebuilding. Scheduled work and all non-read HTTP methods pause. The operation restores only its own deployment and refuses to overwrite another concurrent deployment.

The recovery directory is under the current user's platform application-data directory (`%LOCALAPPDATA%\\Scholarity\\account-reset\\<opaque-run-id>` on Windows), outside Git and web assets. The SQL export contains sensitive account hashes and is owner-only. Before mutation, the runner must establish a real Windows one-shot task to delete that export after 24 hours; a failure cancels the task and preserves the export. The pseudonymous JSON report records its path, checksum, byte count, bookmark and task name, but no emails, tokens, passwords, hashes, content bodies or raw uploaded documents.

After the atomic cleanup, both targets are tested with a generated `@example.invalid` account. Signup, password login, authenticated profile access, refresh rotation, and old-token rejection must pass. That smoke account and every session are then deleted through the same scoped cleanup. A further fully clean run is a read-only no-op: no backup, expiry task, session-version increment or timestamp update is made.

Time Travel is the primary whole-database recovery mechanism. Keeping a bookmark or SQL export is **not** proof that destructive restore has been exercised. Do not automatically roll back after a failed smoke test: a restore replaces the current target in place. A separate operator must review the target and restore window. Rehearse SQL restoration only on a scratch D1, including foreign-key ordering and migrations, before using it on hosted data. Use `wrangler d1 time-travel info scholarity-demo --timestamp RFC3339_TIMESTAMP` to inspect the recorded point and Cloudflare's Time Travel documentation for the explicit restore process.



The upload gate has a 450,000,000-byte logical limit and a more conservative physical-size threshold. It rejects rather than risking D1's 500 MB database limit, reserving 50 MB plus a small margin for core records and engine overhead. Rehearse with a representative near-cap database and check the D1 dashboard and daily request/row quotas. A lower `DEMO_STORAGE_BUDGET` can be supplied for a storage-full dry run; it cannot raise the hard cap. On teardown, remove or disable both web Workers, disable the API/Cron trigger, revoke credentials, and remove the isolated synthetic demo data and files.
