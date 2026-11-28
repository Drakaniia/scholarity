# Scholarity Mobile App (Tauri v2) — Technical & Product Specification

**Target Organization:** Central Mindanao University (CMU)  
**Source Requirements:** [main.md](file:///c:/Users/Qwenzy/Desktop/scholarity/main.md)  
**Status:** Draft Specification (Pre-Implementation)

---

## 1. Executive Summary

**Scholarity** is a centralized digital community platform for Central Mindanao University (CMU) students, alumni, college/organization representatives, and administrators. This specification defines the architecture, modules, data model, security controls, and phased delivery plan for the **Scholarity Mobile App** built with **Tauri v2** (Android & iOS), backed by a dedicated **Node.js + Express + PostgreSQL** API and a separate **Admin/Moderation Web** interface.

### Key Agreed Decisions
- **Mobile Target:** Tauri v2 targeting **Android** and **iOS** (`apps/mobile-tauri`).
- **Frontend Stack:** **React + TypeScript + Vite**, **Tailwind CSS + shadcn/ui** (mobile-adapted) with CMU Green & Gold branding and Light/Dark mode support.
- **Backend & Database:** Separate remote **Node.js / Express.js + PostgreSQL** REST API (`apps/api`).
- **Role Split:** **Student**, **Alumni**, and **College/Organization Representative** workflows live in the Tauri mobile app; full **Administrator & Moderation Dashboard** lives in a separate web/desktop app (`apps/admin-web`).
- **Repository Structure:** `pnpm` workspace monorepo (`apps/mobile-tauri`, `apps/api`, `apps/admin-web`, `packages/shared`).
- **Verification:** Hybrid — automatic email verification for `@cmu.edu.ph` student addresses; ID/document upload + Administrator review for Alumni and Organization Representatives (and students without institutional email access).
- **Anonymous Posting:** `author_id` stored internally in PostgreSQL, **strictly stripped** from all public API responses/DTOs, and only accessible to authorized moderators via audited reveal actions logged in `moderation_logs`.
- **Auth & Offline Caching:** JWT + refresh tokens stored in **Tauri Stronghold** (encrypted local vault); **TanStack Query** persisted cache for offline reading of Campus Guide and recent announcements.
- **Studebate Mechanics (Approved):** Structured stance-based threads (**Pro / Con / Neutral** tags on arguments) with **constructive upvotes** (no user-level popularity karma).
- **Campus Map:** **MapLibre GL / OpenStreetMap** with custom CMU building pins + **offline-cached SVG/vector fallback**.
- **Notifications:** **Firebase Cloud Messaging (FCM)** via Tauri mobile push plugin + in-app Notification Center (read/unread).
- **Media Storage:** Local filesystem storage on the Node.js/Express server, served via controlled static/authenticated media routes.
- **Delivery Phasing:** Phased rollout (Phase 1 Core → Phase 2 Community/Anonymous/Studebate → Phase 3 Moderation/FCM/Hardening).

---

## 2. Repository & System Architecture

### 2.1 Monorepo Layout (`pnpm` Workspaces)
```text
scholarity/
├── main.md
├── scholarity-mobile-tauri-spec.md
├── package.json
├── pnpm-workspace.yaml
├── packages/
│   └── shared/                 # Shared TypeScript types, Zod schemas, RBAC constants, API contracts
├── apps/
│   ├── mobile-tauri/           # Tauri v2 (Rust core + Android/iOS targets) + React/Vite frontend
│   │   ├── src/                # React app (pages, components, hooks, TanStack Query, Tailwind)
│   │   ├── src-tauri/          # Rust Tauri v2 config, plugins (stronghold, push, fs), mobile targets
│   │   └── package.json
│   ├── api/                    # Node.js + Express.js + PostgreSQL (Prisma or Drizzle/Knex) + local media
│   │   ├── src/
│   │   ├── uploads/            # Local filesystem media storage (public/ and protected/ subfolders)
│   │   └── package.json
│   └── admin-web/              # React + Vite Admin & Moderation web dashboard
└── ...
```

### 2.2 High-Level Architecture
- **Mobile Client (`apps/mobile-tauri`):**
  - Renders UI inside Tauri's native WebView (Android WebView / iOS WKWebView).
  - Uses Tauri Rust plugins for secure secret storage (`tauri-plugin-stronghold`), push notifications (FCM), deep links, and network/file helpers.
  - Communicates with `apps/api` over HTTPS (REST + JSON, with multipart/form-data for media uploads).
- **Backend API (`apps/api`):**
  - Stateless Express.js REST API using JWT access tokens + rotating refresh tokens.
  - Enforces all RBAC, validation, rate limiting, and anonymous-post sanitization **on the server** (never trusting client state).
  - Stores uploaded images and verification documents on the server's local filesystem (`uploads/`).
- **Admin Web (`apps/admin-web`):**
  - Consumes the same `apps/api` admin/moderation endpoints for reviewing verification requests, moderating reports, managing official announcements/events/campus data, and viewing audit logs.

---

## 3. User Roles & Permissions (RBAC)

| Capability | Student (Mobile) | Alumni (Mobile) | Org Rep (Mobile) | Admin (Web) |
| :--- | :---: | :---: | :---: | :---: |
| Register, login, password recovery | Yes | Yes | Yes | Yes |
| Auto-verify via `@cmu.edu.ph` | Yes | No | No | N/A |
| Submit ID/document for verification | Fallback | Yes | Yes | Reviews |
| View Dashboard, Announcements, Calendar, Campus Guide | Yes | Yes | Yes | Yes |
| Create/Edit/Delete own Community Posts & Comments | Yes | Yes | Yes | Any (Mod) |
| Create Anonymous Posts (verified users only) | Yes | Yes | Yes | No (Mod only) |
| Participate in Studebate (Pro/Con/Neutral + upvote) | Yes | Yes | Yes | Moderate |
| Report posts, comments, or debate arguments | Yes | Yes | Yes | Reviews |
| Submit Org Announcements / Events for approval | No | No | Yes | Approves/Publishes |
| Manage Org Profile | No | No | Yes (own org) | Yes (all) |
| Review verification requests & moderation reports | No | No | No | Yes |
| Suspend/restrict accounts & view `moderation_logs` | No | No | No | Yes |
| Reveal anonymous post `author_id` (audited) | No | No | No | Yes (logged) |

> **Backend Enforcement:** Every endpoint checks `req.user.role`, `req.user.verification_status === 'verified'`, and `req.user.status === 'active'`. Suspended or unverified users are blocked at the API middleware layer.

---

## 4. Functional Modules Specification

### Module 1: Authentication, Verification & Account Management
- **Registration & Login:** Email + password (Argon2id or bcrypt hashing), returning short-lived JWT access token + rotating refresh token stored in **Tauri Stronghold**.
- **Hybrid Verification Flow:**
  1. **Students:** If registered with `@cmu.edu.ph`, send an email verification link/OTP; upon confirmation, account transitions to `verified` automatically. Students without an active `@cmu.edu.ph` email can upload a Student ID / COR for manual Admin review.
  2. **Alumni:** Register with personal email + upload Alumni ID / diploma / transcript proof → `pending_verification` until Admin approves.
  3. **College / Organization Representatives:** Verified Student/Alumni requests Org Rep role with endorsement/appointment letter + target `organization_id` → Admin approves.
- **Password Recovery:** Time-limited, single-use token sent via email.
- **Profile Management:** Display name, bio, college/department, graduation year (alumni), avatar, and minimal PII (per RA 10173).

### Module 2: Mobile Dashboard
- **Home Feed Summary:**
  - Pinned/latest **Official Announcements** (visually badged to distinguish from student content).
  - **Upcoming Events** carousel (next 7 days).
  - **Featured Studebate** topics.
  - **Recent Community Posts** preview.
  - Unread **Notification** badge count in the top bar.
- **Navigation:** Mobile-first bottom navigation bar (`Home`, `Community`, `Studebate`, `Campus`, `Profile`) + quick-access drawer/sheet for `Calendar` and `Org Submissions` (for Org Reps).

### Module 3: Announcements
- **Categories:** Academic, Administrative, Scholarship, Student Affairs, Organization, Emergency/Advisory.
- **Display:** Title, rich/markdown body, category badge, publishing authority (e.g., *Office of the University President* or *Supreme Student Council*), publication timestamp, and optional banner image.
- **Org Rep Workflow:** Org Reps submit draft announcements via mobile → status `pending_approval` → Admin reviews/edits/publishes in `admin-web` → triggers push notification.

### Module 4: Calendar & Events
- **Views:** Monthly/weekly calendar strip + chronological upcoming events list, filterable by category and college/organization.
- **Event Details:** Title, description, start/end datetime, campus location (linked to Module 5 building pin if applicable), organizer, and optional cover image.
- **Submissions:** Org Reps submit events (`pending_approval`); Admins approve/publish/archive.

### Module 5: Campus Information & Interactive Guide
- **Interactive Campus Map:**
  - Powered by **MapLibre GL** with OpenStreetMap tiles centered on CMU (Musuan, Maramag, Bukidnon).
  - Custom interactive pins for colleges, administrative buildings, dormitories, library, hospital, and landmarks.
  - **Offline Fallback:** Bundled/cached simplified **SVG/vector campus map** with clickable building pins when the device has no internet connection.
- **Building & Info Directory:** Searchable list of buildings (description, offices inside, operating hours, photo) plus **University History, Culture, and Traditions** sections, cached locally via TanStack Query for offline reading.

### Module 6: Community Posts
- **Features:** Create text + optional image posts, edit/delete own posts, threaded comments/replies, lightweight reactions, search/filter by recent or category, and report inappropriate content.
- **Permissions:** Only `verified` and `active` users can create posts or comments.

### Module 7: Anonymous Posting (Privacy-Critical)
- **Eligibility:** Only `verified` users can post anonymously (prevents unverified spam while protecting identity).
- **Identity Protection:**
  - `posts.is_anonymous = true` with `posts.author_id` stored internally.
  - **Strict API Sanitization:** All public post/comment serializers MUST omit `author_id`, `author`, `email`, and any user-identifying metadata when `is_anonymous === true`, returning a fixed placeholder (`author: { displayName: "Anonymous CMUan", badge: "Verified" }`).
  - **Moderator Accountability:** If an anonymous post is reported, authorized Admins in `admin-web` can view the report and, only when necessary, trigger an explicit `POST /admin/reports/:id/reveal-author` action that records the moderator ID, reason, and timestamp in `moderation_logs`.

### Module 8: Studebate (Structured Discussions)
- **Identity:** Dedicated to constructive discourse—not a generic social feed.
- **Approved Mechanics:**
  - Topics organized by category (Campus Policy, Academics, Culture, Student Welfare, etc.).
  - Each argument/response requires selecting a stance tag: **`PRO`**, **`CON`**, or **`NEUTRAL`**.
  - Users can **upvote** constructive arguments (per-argument helpfulness signal; no user-level karma/leaderboard).
  - Supports nested replies to specific arguments and content reporting.

### Module 9: Reporting & Moderation
- **Mobile Side:** Users can report any post, comment, or Studebate argument with a predefined reason category (Harassment, Hate Speech, Misinformation, Spam, Doxxing/Privacy Violation, Other) + optional details.
- **Admin Side (`admin-web`):** Queue of `pending` / `reviewed` reports, actions to `dismiss`, `remove_content`, `warn_user`, or `suspend_user` (temporary or permanent), all recorded immutably in `moderation_logs`.

### Module 10: Notifications
- **Triggers:** New official announcements, upcoming event reminders, replies/comments on user's posts or Studebate arguments, verification status updates, and moderation notices.
- **Delivery:**
  - **FCM Push Notifications** via Tauri mobile push plugin (storing device `fcm_tokens` per user, with logout cleanup).
  - **In-App Notification Center** with read/unread state, mark-all-as-read, and deep-link navigation to the target announcement/post/debate.

---

## 5. Database Schema (PostgreSQL)

Core normalized tables (all with `id` UUID PK, `created_at`, `updated_at` where appropriate):

1. `roles` (`id`, `name`: `student` | `alumni` | `org_rep` | `admin`)
2. `users` (`id`, `email`, `password_hash`, `role_id` FK, `display_name`, `student_id_number` nullable, `college`, `graduation_year` nullable, `avatar_media_id` FK nullable, `verification_status`: `pending` | `verified` | `rejected`, `account_status`: `active` | `suspended`, `email_verified_at`, `created_at`, `updated_at`)
3. `verification_requests` (`id`, `user_id` FK, `requested_role_id` FK, `organization_id` FK nullable, `document_media_id` FK, `status`: `pending` | `approved` | `rejected`, `reviewed_by` FK nullable, `review_notes`, `reviewed_at`)
4. `refresh_tokens` (`id`, `user_id` FK, `token_hash`, `device_info`, `expires_at`, `revoked_at`)
5. `fcm_tokens` (`id`, `user_id` FK, `token`, `platform`: `android` | `ios`, `last_seen_at`)
6. `media_files` (`id`, `uploader_id` FK, `storage_path`, `mime_type`, `size_bytes`, `visibility`: `public` | `protected`, `created_at`)
7. `organizations` (`id`, `name`, `acronym`, `description`, `logo_media_id` FK nullable, `status`)
8. `organization_members` (`id`, `organization_id` FK, `user_id` FK, `position`, `is_rep`, `approved_at`)
9. `announcements` (`id`, `author_id` FK, `organization_id` FK nullable, `title`, `body`, `category`, `banner_media_id` FK nullable, `status`: `draft` | `pending_approval` | `published` | `archived`, `published_at`)
10. `events` (`id`, `author_id` FK, `organization_id` FK nullable, `campus_location_id` FK nullable, `title`, `description`, `category`, `starts_at`, `ends_at`, `cover_media_id` FK nullable, `status`: `pending_approval` | `published` | `archived`)
11. `campus_locations` (`id`, `name`, `code`, `category`, `description`, `latitude`, `longitude`, `svg_x`, `svg_y`, `photo_media_id` FK nullable)
12. `university_information` (`id`, `slug`, `title`, `section`: `history` | `culture` | `traditions` | `geography`, `content`, `sort_order`)
13. `posts` (`id`, `author_id` FK, `title` nullable, `body`, `category`, `media_id` FK nullable, `is_anonymous` boolean, `status`: `active` | `removed`, `created_at`, `updated_at`) — *index on `(is_anonymous, created_at)`*
14. `comments` (`id`, `post_id` FK, `author_id` FK, `parent_comment_id` FK nullable, `body`, `status`: `active` | `removed`, `created_at`)
15. `debates` (`id`, `creator_id` FK, `topic`, `description`, `category`, `status`: `open` | `closed` | `removed`, `created_at`)
16. `debate_replies` (`id`, `debate_id` FK, `author_id` FK, `parent_reply_id` FK nullable, `stance`: `pro` | `con` | `neutral`, `body`, `upvote_count`, `status`: `active` | `removed`, `created_at`)
17. `debate_reply_upvotes` (`reply_id` FK, `user_id` FK, PK `(reply_id, user_id)`)
18. `reports` (`id`, `reporter_id` FK, `target_type`: `post` | `comment` | `debate_reply`, `target_id` UUID, `reason`, `details`, `status`: `pending` | `dismissed` | `action_taken`, `reviewed_by` FK nullable, `reviewed_at`)
19. `moderation_logs` (`id`, `moderator_id` FK, `action_type`, `target_type`, `target_id`, `reason`, `metadata` JSONB, `created_at`)
20. `notifications` (`id`, `user_id` FK, `type`, `title`, `body`, `reference_type`, `reference_id`, `is_read` boolean, `created_at`) — *index on `(user_id, is_read, created_at)`*

---

## 6. Security, Privacy & Media Handling

- **RA 10173 (Philippine Data Privacy Act of 2012):**
  - Collect minimal personal data during registration.
  - Display clear privacy notice & consent checkbox on signup.
  - Store verification documents (IDs/CORs) in `uploads/protected/` (never publicly served; accessible only via authenticated Admin-only endpoint `GET /api/media/protected/:id`).
- **Media Upload Hardening:**
  - Validate MIME type via magic bytes (allow `image/jpeg`, `image/png`, `image/webp`, `application/pdf` for verification docs only).
  - Enforce file size limits (e.g., 5 MB per image, 10 MB per verification PDF) and randomize stored filenames (UUIDs) to prevent path traversal.
- **API Security:**
  - Helmet headers, strict CORS, Zod request validation, parameterized SQL queries (SQLi prevention), HTML/Markdown sanitization (XSS prevention), and rate limiting (`express-rate-limit`) on auth, posting, and reporting endpoints.

---

## 7. Phased Delivery Plan

1. **Phase 0: Foundation & Tooling**
   - Initialize `pnpm` monorepo (`packages/shared`, `apps/api`, `apps/mobile-tauri`, `apps/admin-web`).
   - Set up PostgreSQL schema/migrations, Express API skeleton, Tauri v2 Android/iOS targets, Tailwind + shadcn/ui + CMU theme.
2. **Phase 1: Core Platform (v0.1)**
   - Auth + Hybrid Verification + Stronghold token storage.
   - Mobile Dashboard, Official Announcements, Calendar & Events, Campus Map (MapLibre + offline SVG fallback) & University Info.
   - Basic `admin-web` for verification approvals and publishing announcements/events.
3. **Phase 2: Community & Discourse (v0.2)**
   - Community Posts & Comments + local media upload/serving.
   - Anonymous Posting with strict API identity stripping.
   - Studebate (`PRO`/`CON`/`NEUTRAL` stance threads + constructive upvotes).
4. **Phase 3: Safety, Notifications & Hardening (v1.0)**
   - Reporting flow + `admin-web` Moderation Dashboard + `moderation_logs` + audited anonymous author reveal.
   - FCM Push Notifications (Android & iOS) + In-App Notification Center.
   - End-to-end security testing, RA 10173 compliance review, and mobile build verification.

---

## 8. Open Risks & Prerequisites

- **Mobile Build Toolchains:** Building Tauri v2 mobile requires Rust (`rustup` Android/iOS targets), Android Studio/NDK on Windows/macOS, and **macOS + Xcode** specifically for iOS builds/signing.
- **Local Filesystem Media Scaling:** Local disk storage on the Express server is simple for v1 but requires regular backups and migration to object storage (S3/R2) if deploying across multiple API instances later.
- **Tauri v2 FCM Plugin Maturity:** Verify the exact Tauri v2 mobile push notification plugin/bridge for Android (`google-services.json`) and iOS (APNs + FCM) early in Phase 0/3.
