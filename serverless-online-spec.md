# Scholarity: Serverless School Demo Specification

**Status:** Revised for the school project presentation. This is a spec only; it does not authorize deployment or paid services.

## 1. Goal and confirmed scope

Publish the Scholarity student website and admin dashboard on free HTTPS `*.workers.dev` URLs for the school presentation. Both sites use one shared demo backend without the developer’s computer or a long-running server. Preserve SCL branding. A custom domain, installed Tauri builds, and a real-data production launch are out of scope.

- **Backend:** Hono on Cloudflare Workers Free and Cloudflare D1 for all demo data and uploads. No separate object storage, paid add-on, or payment method is required by the proposed design.
- **Access:** Anyone with the student URL can browse sample public content. Mutating and protected flows use organizer-issued test accounts or organizer-controlled test identities; no unrestricted self-signup in demo mode. Preserve role checks, staff authorization, and private access to verification files.
- **Initial data:** Apply D1 migrations, then run an explicit organizer CLI seed to create a test Admin, test student identities, and sample public content. Do not import any real users, school records, or existing files.
- **Outages:** Show cached public content when available and label it stale/offline. Never silently switch to local sample data or report an unsaved operation as successful.
- **Delivery:** Demo account flows must work without email. Keep in-app notifications and scheduled reminders for synthetic demo accounts; defer real mail delivery and browser/mobile push.
- **Cost:** Strictly free. No paid subscription or overages; reduce traffic or demo workload if needed.
- **Data:** Use only fabricated identities, content, and student ID fixtures. Do not collect or store real documents. Institutional sign-off for real-document handling is not a demo release gate.

## 2. Current system and deployment changes

- The two Vite frontends use `VITE_API_URL` or fall back to `http://localhost:4000` (`apps/mobile-tauri/src/lib/api.ts`, `apps/admin-web/src/api.ts`). The student client also has local demo and persisted-query behavior (`apps/mobile-tauri/src/main.tsx`). The hosted school demo is a shared environment; it must not depend on localhost or activate the existing local-only demo path on network failure.
- `apps/api/src/app.ts` assembles the Express routes and middleware. `apps/api/src/index.ts` starts a listener, applies migrations, seeds local data, and runs a reminder interval. The Worker must handle HTTP and scheduled invocations without depending on a process startup sequence or background timer.
- `apps/api/src/lib/db.ts` uses PostgreSQL or local PGlite and exposes interactive transactions. `apps/api/db/001_schema.sql` uses PostgreSQL semantics. D1 uses SQLite semantics; a connection-string change is not a migration.
- `apps/api/src/lib/media.ts` checks file signatures and currently writes to local disk. The hosted demo replaces disk writes with D1 BLOBs and enforces an 800 KB maximum after compression.
- `apps/api/src/lib/auth.ts` uses `bcryptjs` for password hashing and verification. The Worker port replaces it with native Web Crypto.
- `apps/api/src/lib/mailer.ts` uses SMTP or a dev outbox that can log message contents. Do not ship that logging behavior to hosted Workers. `apps/api/src/lib/notify.ts` writes in-app notifications, optionally sends FCM push, and uses PostgreSQL-specific scheduling queries. The demo does not need an SMTP provider or FCM.

## 3. Proposed deployment design

### Hosting and routing

Deploy both Vite builds as Cloudflare Workers Static Assets on separate HTTPS provider URLs, with SPA route fallback for deep links. Deploy one logical API Worker with a D1 binding and a scheduled handler. Prefer forwarding `/api/*` from each frontend to the shared API through a Worker service binding; measure the routing overhead against free limits. Keep SPA fallback out of API routes. If a separate public API URL is needed, restrict browser CORS to the exact demo origins and verify that authorization works independently of CORS. Resolve public media URLs correctly for each frontend and test cross-origin resource behavior.

Use a named Wrangler `demo` environment with a dedicated D1 database, secrets, and schedules. Do not bind any real-data resources. Make deployment repeatable from source via Wrangler/CI with least-privilege credentials. Record the student and staff URLs in the presentation runbook. Keep non-API static assets on the static path so ordinary page loads do not invoke the API.

### API and D1

Port the Express routes and middleware to **Hono**, using native Fetch requests and responses and Worker bindings. Do not bundle Express or a Node HTTP listener in the Worker. Inventory public content, auth, community, StuDebate, profile and verification, and admin contracts; preserve validation, shared DTOs, role checks, response shapes, and permissions except for the documented demo access and email differences. Set strict request and pagination bounds before expensive parsing or database work.

Use native `crypto.subtle` instead of `bcryptjs` for password hashing and verification. Specify PBKDF2-HMAC-SHA-256 via `deriveBits`, a unique cryptographically random salt per password, versioned algorithm/work-factor metadata, and timing-safe comparison. Use an appropriate modern work factor supported by Workers; do not use a bare SHA-256 digest or weaken the work factor just to pass the demo. Benchmark the end-to-end auth route on a deployed Free Worker; native crypto can be faster but does not guarantee compliance. If safe password hashing and the route cannot fit together, block that configuration and use an explicitly approved bounded, credential-based demo alternative (for example, random organizer-issued high-entropy access tokens), not reduced hashing or unauthenticated access.

Write ordered D1 migrations applied explicitly before the demo; do not seed or migrate on request. Port PostgreSQL-specific types/functions, generated IDs, booleans, timestamps, arrays, `ILIKE`/search semantics, and time calculations as applicable. Use parameter bindings and preserve constraints, indexes, uniqueness, foreign keys, ordering and pagination. Store timestamps as UTC and preserve Manila-time presentation. Redesign multi-step transactions as atomic statements or guarded D1 batches; test token rotation, verification decisions, and reminder deduplication under concurrency.

Load required secrets from Cloudflare secret storage and fail closed when needed configuration is missing. Keep credentials out of static assets, hosted logs, source control, and CI output. Preserve short-lived access and controlled refresh/revocation, and test sign-out on a shared device. Apply limits to auth, uploads, posting, and other high-cost actions without depending on per-instance memory. Audit privileged actions without logging credentials or file contents. No self-assigned roles, default passwords, or demo-control endpoints callable without organizer authorization.

### Manual CLI seed for the presentation

Provide a future organizer-only seed wrapper and a sample public-content SQL fixture. Run migrations first. The wrapper confirms the exact allowlisted demo database and explicit local/remote target and refuses other environments. It prompts securely for the one-time Admin password (or generates a high-entropy one), uses the same versioned hash format as the Worker, and generates a short-lived, access-restricted SQL file containing only hashes and synthetic data. It must not take a plaintext password as a command-line argument or echo it into terminal/CI logs. Provision one organizer Admin and the desired synthetic student identities; use stable fixture IDs for listings and events. Re-running the seed must not duplicate content, overwrite live demo edits without an explicit reset, silently rotate credentials, or promote an unrelated existing account. Remove the temporary SQL file afterward and deliver credentials privately.

Example invocation **for the planned wrapper/runbook**, not an existing script or a command to run now (`DEMO_DB` is the demo binding; substitute the path returned by the wrapper):

```sh
pnpm exec wrangler d1 execute DEMO_DB --env demo --local --file "demo-seed.generated.sql"
pnpm exec wrangler d1 execute DEMO_DB --env demo --remote --file "demo-seed.generated.sql"
```

Rehearse locally, seed remotely only after confirming the target, and smoke-test student and Admin sign-in plus visibility of the sample content. Account recovery for the presentation may use an explicit operator-only credential reissue procedure that revokes existing sessions; ordinary seed reruns must not perform a reset.

### D1 file storage, compression, and access

Store **all uploaded files** in the demo D1 database: post images, verification images and PDFs, and any other enabled upload types. Bind compressed bytes as binary BLOBs, not base64. Store file ID, owner, purpose, visibility, MIME, and byte length separately from the BLOB so feeds, search, and account queries never fetch file contents. File endpoints fetch only the requested file and return a validated content type with `X-Content-Type-Options: nosniff`. Serve post images under existing post visibility rules; check existing owner/reviewer rules on every protected read and send `Cache-Control: private, no-store`. Protected files must never appear through public media routes or offline caches.

**800 KB per upload (800,000 bytes):** Resize and re-encode images before transfer. Optimize PDFs on the client where feasible or require a pre-compressed, legible PDF. If the compressed result still exceeds the limit, ask for a smaller file. Enforce the actual byte limit and allowed file signatures on the Worker using bounded reads; do not trust the file name, MIME declaration, or declared length. Return `413` for oversized uploads. Do not compress in the Worker; benchmark full-size BLOB binds and reads against the Free CPU limit, including D1 serialization. Any chunking must preserve the same total limits and keep incomplete files inaccessible.

**450 MB shared file cap (450,000,000 bytes):** Authorized demo users can upload as long as the next file fits. There is no fixed file-count cap or per-user storage allotment. Count the bytes of all persisted uploads, including pending, unattached, or seeded files. Guard admission and update the byte ledger in the same D1 transaction as storing the file and metadata. An independent read followed by a write is not safe under contention. Rejected or failed uploads must not consume the ledger; retries must not double-count; deletion and orphan cleanup must release logical capacity atomically.

Return `507` with a stable `upload_storage_full` code if the next upload would exceed either the file budget or the physical headroom guard below. Explain that new attachments are unavailable until space is freed. Keep existing files readable, preserve post drafts, and let users publish without an image. Never mark a verification submission complete if its file was rejected. Sign-in, text-only posts, and comments do not pass through the upload gate.

Only purpose-built synthetic verification fixtures marked `DEMO` or `NOT A REAL ID` are allowed. Show that requirement in the UI and limit verification submissions to designated test accounts. Prefer a picker of vetted fixtures or allow only vetted fixture bytes; file-signature checks cannot tell a real ID from a dummy one. Do not solicit real names, school emails, or ID scans. Keep document access checks and purge demo file rows after the presentation. No institutional policy sign-off is required for this synthetic-only demo.

### Email and reminders

No custom domain or mail service is required for the hosted demo. Define a server-side `DEMO_AUTH_MODE` with a deny-by-default setting. Enable `seeded` only with an explicit `APP_ENV=demo` and isolated demo bindings: mark only organizer-issued synthetic accounts email-verified at seed time or by a narrowly scoped organizer action. Do not auto-verify arbitrary addresses, change student-document verification status, bypass passwords, or expose an account-reset bypass. On the hosted reset screen, state that no mail is sent and direct testers to the organizer for credential reissue; never display a valid OTP or reset link to the requester. Keep public responses generic to avoid exposing whether an address is listed.

For an optional OTP/reset walkthrough on localhost, document a `local-outbox` setting for `wrangler dev` with local demo bindings and synthetic recipients only. If a presenter needs to see the challenge, print it only to the organizer’s private local terminal or provide a local-only inbox; mask the recipient, keep codes single-use and short-lived, and do not echo secrets to shared or recorded output. Hosted and non-demo environments reject this setting; hosted logs may record event type/status without the code, full reset link, or credential. Neither fallback is active in any future real-user deployment.

Replace the local reminder interval with a Cloudflare Cron Trigger, initially targeting the existing 15-minute cadence and upcoming-24-hour event rule. Use durable deduplication per recipient and event, or a durable job ledger with bounded fan-out; retries must not omit reminders or create duplicates. Do not mark a job complete before its intended writes are durable. Cap work per invocation and show delayed/missed work in operational metrics. Benchmark reminder fan-out with realistic active account counts; it consumes D1 writes for each recipient. Defer FCM and browser push.

### Offline and degraded service

Cache only approved public content for offline browsing with a visible stale/offline indicator and retry. Use the current persisted-query approach where appropriate; verify cached content is accessible after refresh if the app shell is available. A cold visit with nothing cached should show an actionable retry state rather than fabricated content; add a minimal app-shell strategy if cold reload after prior use is an explicit acceptance target. Authenticated state, drafts containing private data, staff responses, and documents must not be served from a shared or public cache. Do not queue writes in v1; keep meaningful user feedback after a failed save, and refresh live data on reconnection. Dashboard failures must not look like a successful moderation action. The hosted build must ignore stale flags or sessions from the local-only demo mode.

## 4. Strictly free capacity and demo readiness

Confirm current provider limits before implementation. Cloudflare documents **500 MB per D1 Free database**, **5 GB total across the account**, and **2,000,000 bytes per BLOB or row**. Workers Free allows **100,000 requests/day and 10 ms CPU per HTTP or Cron invocation**; D1 Free allows **5 million rows read/day and 100,000 rows written/day**. Measure CPU, fan-out, write amplification, physical database growth, and abandoned uploads. Do not rely on paid upgrades or resources that require a payment method.

**Hard CPU acceptance:** Keep every HTTP and Cron invocation under 10 ms CPU for supported demo workloads. Use 8 ms as a profiling target for headroom and treat any observed invocation at or above 10 ms or any CPU-limit error in the rehearsal as a failure. Measure CPU, not elapsed wall time, on actual Workers Free (including cold starts, authentication, malformed requests, max supported uploads, and scheduled fan-out). Bound pagination, request bodies, and job batches; stream file payloads and reduce supported workload rather than depending on Cloudflare burst tolerance. The spec is not a runtime performance result.

**Protect core writes:** The 450 MB payload cap is a ceiling, not a promise of 450 MB of usable file storage. SQLite pages, file metadata, indexes, and non-file records also count against the 500 MB database limit. Maintain a second, conservative admission guard using measured physical D1 size and reserved growth for pending uploads and non-file writes; stop uploads sooner if the next file would leave less than **50 MB of physical database headroom**. Account for concurrency and stale metrics; pause admission if safe headroom cannot be established. Logical deletion may free reusable pages without shrinking the reported database size. Resume uploads only when available safe capacity can be demonstrated. Independent provider outages, daily usage quotas, and unbounded non-file growth can still affect core features; monitor those separately.

Set conservative pause thresholds after rehearsal. Bound simultaneous uploads and expensive requests, reserve capacity for admin review and cleanup, and cap notification work. Cache public non-sensitive responses; use indexes and pagination to limit scans. Monitor Worker CPU/errors, D1 row quotas, logical upload bytes, and physical database size. There is no mail-provider or institutional policy gate for the demo.

## 5. Execution and acceptance plan

1. **Benchmark first:** Check Workers Free account limits and run the Hono/Web Crypto proof with representative routes, bad inputs, and Cron work. Record CPU and validate strict zero spend without relaxing auth security.
2. **Rehearse setup:** Run D1 migrations and seed locally; rerun to check idempotence, and test that the wrapper refuses the wrong database. Execute the remote seed only against the isolated demo target, verify sample content and student/Admin sign-in, and confirm test credentials are not emitted or committed.
3. **Rehearse email-free flows:** Verify seeded accounts sign in without delivery, existing role gates still apply, public visitors cannot request auto-verification or reset someone else's password, and an organizer can reissue a test credential and revoke old sessions. Confirm hosted logs contain no codes, reset URLs, or passwords and that local-only outbox mode is rejected on the hosted Worker.
4. **Rehearse the presentation:** Open both `.workers.dev` sites from a fresh browser; check deep links, routing, SCL icons, moderation, in-app reminders, duplicate Cron ticks, and outage behavior. Verify that visible post images load and dummy verification documents are denied to anonymous and unrelated users, readable by authorized users, and never cached publicly.
5. **Rehearse file limits:** Test compressed images and PDFs at 800,000 and 800,001 bytes, interrupted uploads, retries, exact-fit and one-byte-over admissions, racing mixed-purpose uploads, and early pauses at the physical headroom threshold. Use a lower cap for repeatable tests and a representative near-cap D1 rehearsal for physical growth. Verify that full storage yields the capacity message, preserves drafts, and leaves existing downloads, sign-in, text-only posts, and comments working. Verify that deletion and orphan cleanup reconcile usage without over-admitting the next upload.
6. **Run and clean up:** Confirm the test accounts, seeded event timing, Free CPU results, and storage controls before sharing URLs. Keep facilitator credentials private and prepare a rollback or reset procedure. After the presentation, disable demo access, revoke accounts/sessions, and remove synthetic records and BLOBs.

## 6. Items to specify before the presentation

- **Cloudflare setup:** Account owner, demo D1 binding/ID, public URLs, storage monitoring and free-plan checks, and who can run the seed wrapper.
- **Rehearsal load:** Expected attendees and concurrent test actions, largest fixture, event time, CPU results, pause thresholds, and supported browsers.
- **Demo materials:** Test account list, sample public content, synthetic ID fixtures, who holds organizer credentials, and when to tear down the demo.

## References

- [Cloudflare D1 overview and SQLite semantics](https://developers.cloudflare.com/d1/)
- [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Cloudflare Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/)
- [Wrangler D1 commands](https://developers.cloudflare.com/d1/wrangler-commands/)
- [Cloudflare Workers SPA asset routing](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/)
- [Cloudflare D1 platform limits](https://developers.cloudflare.com/d1/platform/limits/)
- [Cloudflare D1 binding API and BLOB type conversion](https://developers.cloudflare.com/d1/worker-api/)
