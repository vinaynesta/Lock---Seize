# Lock roadmap: features, effort and priority

This is the working plan for everything after the MVP. Work through it top to bottom.
Before starting a feature, re-read its entry. After finishing one, tick it off and update
[`decisions.md`](decisions.md) if it settled an open question.

- Architecture as built: [`architecture.md`](architecture.md) (update it when a feature changes the diagrams)
- Design reference: [`Lock_High_Level_Detailed_System_Design.md`](Lock_High_Level_Detailed_System_Design.md)
- Decisions already taken: [`decisions.md`](decisions.md)

_Last reviewed: 2026-11-29 (6.1–6.4 built)_

---

## How to read this

**Priority**

| Level | Meaning |
|---|---|
| **P0** | Blocks other work or leaves the repo broken. Do it now. |
| **P1** | Required before any real user data goes in (closed beta). |
| **P2** | Required before a public launch. |
| **P3** | Growth and premium. Build when there is demand. |

**Effort.** One developer who knows the codebase. Includes tests and docs.

| Size | Ideal days |
|---|---|
| **XS** | < 0.5 |
| **S** | 1–2 |
| **M** | 3–5 |
| **L** | 6–10 |
| **XL** | 10+ (split it before starting) |

**Definition of done (every feature)**
- Backend: integration test against embedded Postgres (see `support/IntegrationTest.java`). Schema changes go in a new Flyway migration `V<n>__*.sql`. Never edit `V1`.
- Client: `npx tsc --noEmit && npx expo lint` pass. The screen works on web and on one native target.
- Domain invariants still hold (locked content immutable, non-members get 404, audit trail append-only).
- `README.md` API table and config table updated if endpoints or env vars changed.
- `docs/architecture.md` updated if the feature adds a module, table, event, job or external dependency.
- New domain events go through the outbox (`OutboxPublisher`), never directly to a side effect.
- **Security check after tests pass:**
  - `.gitignore` covers any new build output, env files, keys or logs, and `git status` shows nothing that should be ignored.
  - No hard-coded secrets in the diff. Only dev defaults are allowed, using the `${ENV:default}` pattern.
  - No tokens, passwords or decrypted content in logs.
  - New endpoints have the right auth rule in `SecurityConfig`.

---

## Summary

| # | Feature | Priority | Effort | Depends on | Status |
|---|---|---|---|---|---|
| 0.1 | Repo hygiene: untrack `target/`, restore `application.yml` | P0 | XS | — | ✅ |
| 0.2 | CI pipeline (backend tests + client checks) | P0 | S | 0.1 | ✅ |
| 1.1 | Refresh tokens with rotation | P1 | M | 0.2 | ✅ |
| 1.2 | Rate limiting and login lockout | P1 | S | — | ✅ |
| 1.3 | Scheduler locking (ShedLock) | P1 | S | — | ✅ |
| 1.4 | Production key management (KMS for the KEK) | P1 | M | — | ✅ |
| 1.5 | Observability baseline | P1 | S | — | ✅ |
| 1.6 | Timeline pagination (cursor) and an export without the 200 cap | P1 | S | — | ✅ |
| 2.1 | Media processing worker: thumbnails | P2 | L | 1.3 | ✅ |
| 2.2 | Malware scanning of uploads | P2 | M | 2.1 | ✅ |
| 2.3 | Full ZIP export with original media | P2 | M | 1.6, 2.1 worker seam | ✅ |
| 2.4 | Vault-key rotation on member removal | P2 | L | 1.4 | ✅ |
| 2.5 | Account deletion | P2 | M | Policy C chosen | ✅ |
| 2.6 | Password reset by email | P2 | M | 1.2 | ✅ |
| 2.7 | Push notifications (on this day, capsule reveal, invites) | P2 | M | outbox | ✅ |
| 2.8 | Video/audio transcoding for playback | P2 | L | 2.1 | ✅ |
| 3.1 | MFA (TOTP) | P3 | M | 1.1 | ✅ |
| 3.2 | Storage quotas per plan | P3 | M | — | ✅ |
| 3.3 | Cold-tier archival of old media | P3 | M | 3.2 | ✅ |
| 3.4 | Search over memories | P3 | L | — | ✅ |
| 3.5 | Offline drafts and background upload (client) | P3 | L | — | ✅ |
| 3.6 | Sealed Vault (end-to-end encryption tier) | P3 | XL | 2.4, recovery decision ✅ | ◐ 3.6a–f ✅, 3.6g internal review ✅, format v2 (3.8) ✅; external audit left |
| 3.7 | Sealed follow-ups: re-index older memories, streaming export, in-app playback | P3 | M | 3.6f | ✅ |
| 4.1 | Minimalist UI redesign (design system + every screen) | P2 | S | — | ✅ |
| 3.8 | Sealed format v2: authenticated key wraps, key pinning, bound reflections and media (review F1, F2, F5, F6) | P2 | M–L | 3.6g review | ✅ |
| 4.2 | Upgrade to Expo SDK 58 (F10) | P2 | S | — | ✅ |
| 1.7 | Lockout abuse fix + rate limits shared across instances (1.2 known limits) | P2 | M | 1.2 | ✅ |
| 3.9 | Sealed: passphrase strength check (review F9), offline encrypted drafts, protocol spec for the audit | P2 | M | 3.8 | ✅ |
| 3.10 | Sealed: offline and background upload of photos and videos | P3 | S–M | 3.5, 3.9 | ✅ |
| 3.11 | Sealed protocol test vectors, checked by an independent implementation (audit prep) | P2 | S | 3.9 spec | ✅ |
| 5.1 | Memory map: pin memories and see a vault's memories on a map | P3 | M | — | ✅ |
| 4.3 | Device test checklist + CI check that docs diagrams parse | P2 | S | — | ✅ |
| 5.2 | Map: pick a pin on the map, group nearby pins, one map across all vaults | P3 | M | 5.1 | ✅ |
| 3.12 | Sealed format v3: separate content / media / search subkeys (review I4) | P2 | M | 3.8 | ✅ |
| 3.13 | Native Argon2 (64 MiB, t=3) with a self-test and JS fallback (review F9) | P2 | S | 3.9 | ✅ (native build unverified) |
| 6.1 | Post-quantum hybrid vault-key wrap (X25519 + ML-KEM-768), format v4 | P1 | M | 3.8, before 3.6g audit | ✅ |
| 6.2 | Independent timestamps for the proof of preservation (OpenTimestamps + RFC 3161) | P2 | M | — | ✅ |
| 6.3 | Open, self-describing archive export (BagIt + offline viewer) and a continuity pledge | P2 | M | 2.3, 3.6f | ✅ export · ☐ pledge text (counsel) |
| 6.4 | Accessibility conformance (EN 301 549 / WCAG 2.1 AA, EAA) | P1 | M | 4.1 | ✅ code · ☐ external audit |
| 6.5 | Children and family vaults: COPPA-safe policy and flows | P1 | S–M + legal | — | ☐ proposed |
| 7.1 | Voice memories with on-device transcription | P2 | M | 3.10 | ☐ proposed |
| 7.2 | Photo EXIF: date and pin from the photo, EXIF stripped before upload | P2 | S | 5.1 | ☐ proposed |
| 7.3 | Legacy contacts (digital inheritance) with waiting period and check-ins | P2 | L + legal | 6.1 for sealed | ☐ proposed |
| 7.4 | Vault roles (viewer / contributor) and per-memory audience | P2 | M | — | ☐ proposed |
| 7.5 | Gentle capture: prompts, opt-in reminders, journaling suggestions | P3 | S–M | — | ☐ proposed |
| 7.6 | Search by place and date, trips and anniversaries | P3 | S | 5.1 | ☐ proposed |
| 8.1 | Ask a relative: storyteller requests answered by link, no install | P3 | M–L | 7.1, 7.4 | ☐ proposed |
| 8.2 | Private, expiring share links and an email digest for non-users | P3 | M | 7.4 | ☐ proposed |
| 8.3 | On-device semantic and people search (encrypted embeddings) | P3 | L | — | ☐ proposed |
| 8.4 | Printed memory book (PDF) with QR codes to voice | P3 | M | 7.1 | ☐ proposed |
| 8.5 | "On this day" home-screen widget | P3 | M | — | ☐ proposed |
| 8.6 | Passkey sign-in | P3 | M | — | ☐ proposed |
| 8.7 | Keep and show Content Credentials (C2PA) of imported photos | P3 | S | — | ☐ proposed |

**Rough totals.** P0 ≈ 2 days · P1 ≈ 3–4 weeks · P2 ≈ 8–10 weeks · P3 is open-ended.
**Proposed (phases 6–8, researched 2026-11-22):** phase 6 ≈ 4–5 weeks · phase 7 ≈ 6–8 weeks · phase 8 ≈ 7–9 weeks;
see "Research-based roadmap" below.

---

## P0: fix now

### 0.1 Repo hygiene · XS
**Why.** A fresh clone does not start, and build output pollutes every diff.
- `backend/src/main/resources/application.yml` is listed in `.gitignore` (line 7) and is not tracked. The only copy in git is the stale `backend/target/classes/application.yml`. Spring cannot find its config.
- `backend/target/` (about 120 files: `.class` files, surefire reports) is committed, even though `.gitignore` already lists `target/`.

**Scope**
- `git rm -r --cached backend/target`.
- Remove `backend/src/main/resources/application.yml` from `.gitignore` and commit the file. It holds only `${ENV:dev-default}` placeholders. Real secrets come from env vars.
- Optional: rotate the dev JWT secret and master key defaults, since they are already in history (dev-only, low risk).

**Done when.** A fresh clone followed by the README "no Docker" command starts the API.

> ✅ Done 2026-10-17. Also fixed: `backend/mvnw` was committed without the executable bit.

### 0.2 CI pipeline · S
**Why.** `.github/workflows/` is empty. Nothing checks PRs.

**Scope**
- GitHub Actions: `backend` job (`temurin 21`, `./mvnw -B verify`, Maven cache) and `client` job (Node 20, `npm ci`, `tsc --noEmit`, `expo lint`).
- Run on PRs to `main` and on pushes to `main`.
- Branch protection on `main` that requires both jobs.

**Done when.** A PR shows two green checks and cannot merge while they are red.

> ✅ Workflow added 2026-10-17 (`.github/workflows/ci.yml`). Still to do by hand: enable branch protection on `main` in GitHub settings.

---

## P1: before beta (real user data)

### 1.1 Refresh tokens with rotation · M
**Why.** There is only one access token, with a 1-hour TTL (`lock.jwt.ttl: PT1H`). Mobile users get logged out every hour, and the only fix today is a long TTL, which is a security risk.

**Scope**
- New table `refresh_tokens (id, user_id, family_id, token_hash, expires_at, revoked_at, replaced_by, created_at, user_agent)`. Store only a SHA-256 of the token.
- Access TTL 15 min. Refresh TTL 30 days, sliding.
- `POST /auth/refresh`: rotates on every use. **Reuse detection:** presenting an already-rotated token revokes the whole family.
- `POST /auth/logout` revokes the current family. Password change (`AuthController` change-password) revokes all of the user's families.
- Audit events: `TOKEN_REFRESHED`, `TOKEN_REUSE_DETECTED`, `LOGOUT`.
- Client: keep the refresh token in `tokenStore.ts` (SecureStore on native). In `api/client.ts`, a 401 triggers one refresh (single-flight, so parallel requests share it), then replays the request. If the refresh fails, sign out.

**Files.** `identity/TokenService.java`, `identity/AuthController.java`, `identity/IdentityService.java`, new `RefreshToken*`, `V2__refresh_tokens.sql`, `client/src/api/client.ts`, `client/src/lib/tokenStore.ts`, `client/src/lib/session.tsx`.

**Tests.** Rotation, reuse revokes the family, expiry, password change revokes everything, concurrent refresh on the client.

> ✅ Done 2026-10-17. As built: `RefreshTokenService` (rotation, reuse detection, family revoke), `V2__refresh_tokens.sql`, `POST /auth/refresh` and `/auth/logout` (they ignore the `Authorization` header). Change-password now returns a new token pair for the calling device. A cleanup job deletes expired tokens every 6h. The client refreshes once, shared across parallel requests, on a 401 without an error code. Not done: storing a `user_agent` per token, and automated client tests (the client has no test runner yet).

### 1.2 Rate limiting and login lockout · S
**Why.** `/auth/login` and `/auth/register` have no limits, so password guessing is free. Deletion-request re-auth needs the same protection.

**Scope**
- Bucket4j (in-memory now, Redis-backed later) as a servlet filter. Per-IP and per-email limits on `/auth/*`, and a per-user limit on the deletion-request re-auth.
- Progressive delay or a temporary lockout after N failed logins per account. Audit `LOGIN_FAILED` and `ACCOUNT_LOCKED`.
- Return `429` with a `Retry-After` header. Limits are configurable in `LockProperties`.

**Done when.** A test shows the 6th failed login inside a minute returns 429.

> ✅ Done 2026-10-17, without Bucket4j: Maven Central could not be reached from the dev machine (TLS/PKIX), so it uses a small in-memory sliding window (`security/RateLimiter`). As built:
> - `AuthRateLimitFilter` allows 20 requests per minute per IP per `/auth` endpoint.
> - `LoginAttemptGuard` locks an account for 15 minutes after 5 wrong passwords, from any IP. It counts unknown emails too, so the lockout doesn't reveal which accounts exist. Change-password and deletion re-auth share their own per-user counter.
> - Over the limit returns 429 with `Retry-After`. Limits are configurable under `lock.rate-limit`.
>
> Known limits (both closed 2026-11-08 by 1.7):
> - ~~Counts are per instance. Move them to Redis before running several instances.~~ Shared through Postgres.
> - ~~Anyone can lock out a known email for 15 minutes.~~ The lockout is now per account and IP, with an account-wide backstop (decisions §26).
> - Behind a load balancer, set `LOCK_FORWARD_HEADERS=framework`, or every client will share the balancer's IP.

### 1.3 Scheduler locking (ShedLock) · S
**Why.** `LifecycleJobs` (seal, purge, expire uploads) and `OutboxDispatcher` run `@Scheduled` on every instance. With two instances, jobs run twice: double purges, double event dispatch.

**Scope**
- ShedLock with the JDBC provider and a `shedlock` table migration. `@SchedulerLock` on each job.
- The outbox dispatcher can use `SELECT … FOR UPDATE SKIP LOCKED` instead, so it can scale out. Pick one approach and document it in `decisions.md`.

**Done when.** A test with two dispatcher beans processes each event exactly once.

> ✅ Done 2026-10-17 with `FOR UPDATE SKIP LOCKED` instead of ShedLock, so there is no new dependency and instances share the work instead of one sitting idle. The outbox already used it. Seal, purge and upload-expiry now claim their batches the same way. `ConcurrentJobsIntegrationTest` runs 4 concurrent seal jobs over 40 memories and checks exactly 40 locks and 40 audit events. It fails if `SKIP LOCKED` is removed. The refresh-token cleanup is a single idempotent `DELETE`, so it needs no claim.

### 1.4 Production key management · M
**Why.** The KEK is a config value (`LOCK_MASTER_KEY`). `decisions.md` says to replace it before production.

**Scope**
- `KmsKeyEncryptionService` (AWS KMS first) behind the existing `KeyEncryptionService` interface. Choose it with `lock.crypto.provider=local|aws-kms`.
- Add a `kek_id` / `kek_version` column on the wrapped vault key so KEKs can be rotated. A re-wrap job moves vault keys to a new KEK without touching content.
- Startup check: refuse to boot in the `prod` profile with the dev default key or JWT secret.

**Done when.** Integration test with a fake KMS. The prod profile refuses to start with dev defaults.

> ✅ Done 2026-10-17.
> - **Prod guard:** `ProductionSecretsGuard` (profile `prod`) refuses to boot while `LOCK_JWT_SECRET`, `LOCK_S3_SECRET_KEY` or, with a local KEK, `LOCK_MASTER_KEY` still has its dev default.
> - **KMS:** `AwsKmsKeyEncryptionService` is selected with `LOCK_CRYPTO_PROVIDER=aws-kms` and `LOCK_KMS_KEY_ID`. Credentials come from the default AWS chain (an IAM role in production). It uses a fixed encryption context, and `Decrypt` is pinned to the key id.
> - **Rotation:** `V3__vault_kek_id.sql` records which KEK wrapped each vault key. To rotate: set the new key, put the old one in `LOCK_RETIRED_MASTER_KEYS`, and deploy. `VaultKeyRewrapper` then re-wraps vault keys in batches every 10 minutes, using `SKIP LOCKED`. When the `lock.vaults.kek.stale` metric reaches 0, remove the old key. The same path moves an existing local deployment onto KMS. Memory content is never re-encrypted, so locked memories and integrity proofs are untouched (tested).
> - **Not tested against real AWS:** the tests use an in-memory fake KMS.
> - **Still to do:** the IAM policy (`kms:Encrypt` and `kms:Decrypt` on that one key only) and enabling KMS automatic key rotation. Both are infrastructure, not code.

### 1.5 Observability baseline · S
**Why.** The design doc (§38) lists metrics. There are only bare actuator endpoints today.

**Scope**
- Micrometer + Prometheus endpoint. Custom metrics: memories locked, seal-job lag, outbox backlog and age of the oldest event, upload failures, integrity-check failures.
- Structured JSON logs with a request id. Never log decrypted content or tokens.
- Readiness and liveness probes that include DB and storage health.

> ✅ Done 2026-10-17.
> - **Prometheus registry,** with metrics: `lock.memories.locked`, `lock.memories.purged`, `lock.integrity.failures`, `lock.uploads.failed`, `lock.seal.lag` (seconds), `lock.outbox.pending`, `lock.outbox.dead`, `lock.outbox.oldest.age` and `lock.vaults.kek.stale`. Tags never include user, vault or memory ids.
> - **Request ids:** `RequestIdFilter` adds an `X-Request-Id` to every response and log line. Incoming ids are kept only if they are log-safe.
> - **Logs:** set `LOCK_LOG_FORMAT=ecs` for JSON logs.
> - **Health:** `/actuator/health/readiness` checks DB and storage, `/liveness` is separate, and details are never shown publicly.
> - **Metrics access:** `/actuator/metrics` and `/actuator/prometheus` are **refused on the app port** (403/401). Set `LOCK_MANAGEMENT_PORT` to serve them on a private port for scraping.
> - **Not done:** alert rules and dashboards (infrastructure).

### 1.6 Timeline pagination and an uncapped export · S
**Why.** The timeline uses `limit` only (default 50). `ExportController` silently stops at `EXPORT_LIMIT = 200`, so users with more memories get an **incomplete export without any warning**. That breaks the "export anytime" promise.

**Scope**
- Keyset cursor (`capturedAt, id`) on `GET /vaults/{id}/memories`. The response returns `nextCursor`.
- Export streams the vault in pages (no cap). The JSON is written with a streaming writer.
- Client timeline uses infinite scroll (`useInfiniteQuery`).

> ✅ Done 2026-10-17. `GET /vaults/{id}/memories` takes `?cursor=` and returns `Next-Cursor` when more exist. The body is still a plain array, so older clients keep working. The cursor is an opaque base64 `(occurredAt, id)`. The export uses the same paging. The client shows a "Load older memories" button (`useInfiniteQuery`), with 50 per page.

---

## P2: before public launch

### 2.1 Media processing worker: thumbnails · L
**Why.** `AssetGallery.tsx` loads full-size originals (up to 50 MB photos). That is slow and costly on mobile, and Relive is the core experience.

**Scope**
- On `ASSET_COMPLETED` (outbox), a worker generates WebP derivatives (256 px, 1024 px), strips EXIF GPS from the derivatives only, and stores them under `derived/`. Originals are never modified, so integrity hashes stay valid.
- `asset_derivatives` table. The API returns a thumbnail URL when one exists and falls back to the original.
- Derivatives are *not* part of the integrity proof and *not* object-locked (they can be regenerated).
- Keep the worker in-process for now, behind an interface, so it can move to a separate service or queue later.

> ✅ Done 2026-10-23. `media/AssetProcessor` handles `asset.scanned_clean` from the outbox and writes JPEG derivatives (THUMB 256 px, PREVIEW 1024 px) under `derived/<original key>/`, recorded in `asset_derivatives` (`V4`). As built:
> - JPEG, not WebP: the JDK has no WebP encoder and adding a native one wasn't worth it yet. Re-encoding drops all EXIF (so GPS too), and the EXIF orientation is applied first so phone photos are upright.
> - `GET /assets/{id}/download?variant=thumb|preview` returns the derivative, or the original if there is none (the response's `variant` says which). Asset views list the available `variants`.
> - Derivatives are not in the integrity proof, not object-locked, can be written after locking, and are deleted with their original.
> - A 30-minute backfill job covers photos uploaded before 2.1. The client grid uses THUMB; Relive uses PREVIEW; tapping opens the original.
> - **Not done:** HEIC/HEIF and WebP originals get no thumbnail (ImageIO can't read them), so they fall back to the original. Most iPhone photos arrive as JPEG through the picker, but this needs a decoder before launch if HEIC uploads are common.

### 2.2 Malware scanning · M
- ClamAV sidecar (or a cloud scanning API). Uploads stay `PENDING_SCAN` until clean. Infected files are quarantined, and the asset is marked `REJECTED` and reported to the owner.
- This decides whether memories with unscanned assets can be locked. Recommendation: block locking until every asset is scanned.

> ✅ Done 2026-10-23. Decision: **block locking until every asset is scanned clean** (decisions §16). As built:
> - `complete` now moves a verified upload to `PENDING_SCAN` and publishes `asset.verified`. `AssetProcessor` streams it to the scanner outside any transaction, then commits the verdict: `VERIFIED` (usable) or `REJECTED` with the bytes moved to `quarantine/` and an `ASSET_REJECTED` audit event naming the signature.
> - `ClamAvScanner` speaks clamd's INSTREAM protocol (`LOCK_SCAN_PROVIDER=clamav`). `DevMalwareScanner` only detects the EICAR test file and is the default; the `prod` profile refuses to start with it.
> - A scanner outage leaves assets pending, never "clean": the outbox retries, and a 5-minute sweep picks up anything it gave up on. Metrics: `lock.scan.pending`, `lock.uploads.rejected`.
> - Existing `VERIFIED` draft assets are sent back through the scan by `V4`.
> - **Still to do (infrastructure):** run clamd with `StreamMaxLength` ≥ 2 GB (the compose file has a `scan` profile), and alert on `lock.scan.pending` growing. A user notification for rejected files is 2.7; today the memory screen shows it.

### 2.3 Full ZIP export with original media · M
**Why.** Today's export is JSON only. It is the follow-up named in decisions §13 and a key trust feature for a permanence app.
- `POST /vaults/{id}/exports` starts an async job (outbox). The worker builds the ZIP (manifest JSON + original media + integrity hashes) in storage. The user gets a short-lived download URL and a notification (2.7).
- Export jobs are audited. Only one active export per user per vault. The ZIP expires after 7 days.

> ✅ Done 2026-10-23. `export/ExportService` (`V5__vault_exports.sql`). As built:
> - `POST /vaults/{id}/exports` queues a job (one `QUEUED` per user per vault, enforced by a partial unique index); the outbox worker writes `manifest.json` (`lock-export/v2`: memories, reflections, content hashes, per-file SHA-256 and path) and `media/<memoryId>/<assetId>.<ext>` into a temp file, streaming page by page, then stores it under `exports/`.
> - Exports contain exactly what the requester can see (their own drafts, no unopened capsules or rejected files). Only the requester can see or download one, and only while still a member. The temp file is always deleted.
> - Audited: `EXPORT_REQUESTED`, `EXPORT_COMPLETED`, `EXPORT_FAILED`, `EXPORT_DOWNLOADED`. An hourly job deletes archives after 7 days and fails exports stuck for 6 hours.
> - Client: "Export this vault" on the timeline opens a screen that polls and offers the download.
> - **Not done:** the "ready" notification (2.7; `export.ready` is already published). Archives are not encrypted beyond storage SSE, so the bucket's `exports/` prefix should get a lifecycle rule as a backstop.

### 2.4 Vault-key rotation on member removal · L
**Why.** A removed member who kept the old vault key could decrypt content they obtain later (design §22). The gap is known and listed as "still open".
- Vault keys get versions (`vault_keys(vault_id, version, wrapped_key)`). Ciphertext records its key version.
- Removing a member (or a member leaving) creates a new key version. New content uses the new version.
- Old locked content stays under the old version, because re-encrypting would conflict with the immutability triggers and the integrity hashes. Document this trade-off in `decisions.md` before building.

> ✅ Done 2026-10-23. Trade-off recorded in decisions §15. As built:
> - `V6__vault_key_versions.sql` moves wrapped keys into `vault_keys(vault_id, version, wrapped_key, kek_id)` and adds `memory_reflections.key_version`. `vaults.key_version` is the current version.
> - Removing an **active** member, a member leaving (unless they were the last), or a member's account being deleted adds a version (`VAULT_KEY_ROTATED` audit event). Revoking an invitation does not: the invitee never had the key.
> - New memories and reflections use the current version; each is decrypted with its own. A draft is re-encrypted under the current key when next edited. Locked ciphertext is never touched (tested byte for byte, and the integrity proof still holds).
> - KEK rotation (1.4) now re-wraps every key version (`lock.vaults.kek.stale` counts versions).

### 2.5 Account deletion · M · ⚠ blocked
**Blocked on** a product/legal decision between policies A, B and C (design doc §41). Also needed for GDPR/CCPA.
- Recommended starting point is **Policy C**: personal vaults are purged through the existing deletion-request path (30-day grace). In shared vaults, the user's contributions stay, attributed to a "former member".
- Record the decision in `decisions.md` first. Then reuse the `DeletionRequest` + purge job machinery.

> ✅ Done 2026-10-23 with **Policy C** (decisions §14). As built:
> - `POST /account/deletion-request` (password required, shares the re-auth lockout), `GET` to see it, `DELETE` to cancel. It runs after 30 days (`lock.account.deletion-grace-period`) in `account/AccountService`, one account per transaction, claimed with `SKIP LOCKED`.
> - On execution: personal vaults and all their memories are purged through the same trigger-bypass purge path as single deletions; the user leaves every shared vault (with key rotation, or DORMANT if last); their shared-vault drafts are purged; their exports are deleted; the user row is anonymised (`DELETED`, "Former member", random unusable password) and all sessions revoked. Media is removed by the outbox. `ACCOUNT_DELETED` stays on the audit trail.
> - Member lists now return `displayName`, so remaining members see "Former member".
> - Client: Settings → "Delete account" explains what happens and allows cancelling.
> - **Still open:** legal sign-off on Policy C (decisions "Still open"); reminder notifications at 7 and 1 days (2.7; `account.deletion.requested` is already published).

### 2.6 Password reset by email · M
- Email provider seam (SES/Postmark), single-use reset token (hashed, 30 min), revokes all refresh tokens.
- Content is unaffected because vault keys are wrapped by the KEK, not the password (decisions §2). This only works under server-side encryption. Sealed Vault (3.6) needs a different recovery model.

> ✅ Done 2026-10-24 (decisions §18). `POST /auth/password-reset` always answers 202 (no account
> enumeration; 3 requests per email per hour); `POST /auth/password-reset/confirm` sets the password,
> revokes every session and clears the login lockout. Tokens are single-use, 30 minutes, newest-only,
> stored as SHA-256; the raw token is an HMAC of the row id, so it never sits in the outbox. A signed-in
> password change also kills outstanding links. Email goes through an `EmailSender` seam: `log` (dev)
> or `postmark`; the `prod` profile refuses `log`. Client: "Forgot your password?" on sign-in and a
> `/reset-password?token=` screen.

### 2.7 Push notifications · M
- Expo push tokens per device (`devices` table, design §23).
- Events through the outbox: memory sealed, time capsule revealed, "on this day", vault invitation, deletion request about to execute (reminders at 7 days and 1 day). That last one is a safety feature.
- Also consume the events 2.2, 2.3 and 2.5 already publish: `asset.rejected` (a file failed the malware scan), `export.ready` (ZIP is downloadable) and `account.deletion.requested` (reminders at 7 days and 1 day before the account is deleted).
- Users can choose which notifications they get.

> ✅ Done 2026-10-24 (decisions §19). `devices` (Expo push tokens, moved to the newest account on
> re-registration), `notification_preferences` (opt-outs; deletion reminders cannot be turned off) and
> a `notifications` queue with dedupe keys and scheduled `send_at`. `NotificationEventHandler` turns
> outbox events into notifications: memory locked, capsule opened (scheduled for `revealAt`, sent to
> whoever is a member then), vault invitation, asset rejected, export ready, and deletion reminders at
> 7 and 1 days for memories and the account (cancelled with the request). Daily "On this day" job at
> 09:00 UTC. Texts are generic: no memory content ever goes to a push provider. Sender seam: `log` or
> `expo`; dead tokens are dropped. Client: registers on sign-in (native), unregisters on sign-out,
> opens the right screen on tap, Settings → Notifications.

### 2.8 Video/audio transcoding · L
- HLS/MP4 renditions for playback, generated by the 2.1 worker. Same rules as thumbnails: originals untouched, renditions can be regenerated.

> ✅ Done 2026-10-24 (decisions §17, updated). A `PLAYBACK` derivative: H.264/AAC MP4, at most
> 1280 px, never upscaled, `+faststart`, metadata stripped. Audio gets AAC in MP4. Videos also get
> THUMB/PREVIEW from a still frame. Runs `ffmpeg` behind a `MediaTranscoder` seam
> (`LOCK_TRANSCODE_PROVIDER=ffmpeg`; the Docker image ships it), on temp files so a 2 GB video never
> sits in memory, with a timeout and `-protocol_whitelist file`. A file ffmpeg can't read falls back
> to the original; the memory can still lock. Progressive MP4 rather than HLS: one file plays on every
> phone and browser, and adaptive bitrate is not worth the complexity at these sizes. Tested against
> the real ffmpeg (`FfmpegTranscoderTest`, CI installs it). Same worker also does F7.

---

## P3: growth and premium

| # | Feature | Notes |
|---|---|---|
| 3.1 | **MFA (TOTP)** · M | Required for deletion requests and export once enabled. Recovery codes. |
| 3.2 | **Storage quotas** · M | Per-plan bytes per user. Enforced at `upload` (presign) time. Usage meter in settings. |
| 3.3 | **Cold-tier archival** · M | Move originals of memories older than N months to an infrequent-access tier, and keep derivatives hot. Watch out for retrieval latency in Relive. |
| 3.4 | **Search** · L | Content is encrypted, so Postgres full-text search on plaintext is not available. Options: a search index over client-provided tags/titles only, or an encrypted blind index. Needs a design note first. |
| 3.5 | **Offline drafts + background upload** · L | Local draft storage and a resumable upload queue in the client. |
| 3.6 | **Sealed Vault (E2E)** · XL | Premium tier. Needs a recovery-model decision (design §21) and 2.4 versioned keys. Server-side features (thumbnails, integrity re-check of plaintext, search) degrade. Write a design doc before estimating. |

**P3 status (2026-10-24)**

- ✅ **3.1 MFA.** TOTP (RFC 6238; secret wrapped by the KEK; each 30-second step accepted once) and
  10 single-use recovery codes. With MFA on, login returns an `mfaToken` (an HMAC ticket valid 5
  minutes, deliberately not a JWT) to send with a code to `POST /auth/login/mfa`. Deletion requests
  (memory and account) and both exports need the code in an `X-MFA-Code` header. Wrong codes share
  the lockout. Endpoints under `/account/mfa`. Client: two-step sign-in, Settings → Two-step
  verification, code field on the sensitive screens.
- ✅ **3.2 Storage quotas.** Plans in `lock.quota.plans` (free 5 GB, plus 200 GB, premium 2 TB),
  `users.plan` (null = default). Usage is the bytes of original media in memories the user created,
  including in-flight uploads, so parallel presigns can't overshoot. Enforced at presign (`413
  QUOTA_EXCEEDED`). Nothing preserved is ever touched when over quota. `GET /account/storage` and a
  meter in Settings. No self-service plan change (billing is out of scope).
- ✅ **3.3 Cold tier.** A job tags originals of memories locked over a year ago (`lock-tier=cold`); a
  bucket lifecycle rule (`deploy/s3-lifecycle.json`) moves them to Glacier Instant Retrieval, so Relive
  never waits on a restore. Tagging keeps the object version, retention and checksum. Derivatives
  stay hot. Sealed capsules wait until they have opened. V13 lets the asset trigger accept changes to
  `archived_at` only. Off by default (`LOCK_COLD_TIER_ENABLED`).
- ✅ **3.4 Search.** A per-vault blind index (decisions §21): HMAC tokens of normalised words and
  prefixes, under a key derived from the vault key version. `GET /vaults/{id}/search?q=`. AND across
  words, case and accent-insensitive, prefix of 3+ letters. Same visibility as the timeline; sealed
  capsules don't match until they open. Backfill job for older memories. Client: search box on the
  vault screen.
- ✅ **3.5 Offline drafts + background upload.** Client queue persisted on the device
  (`lib/offlineQueue.ts`): drafts created offline (fixed Idempotency-Key, so a retry can't
  duplicate), and every native upload copied into app storage and sent with the native uploader
  (streamed from disk). Drains on launch and when connectivity returns; permanent failures stay
  visible with Retry/Remove. Native only; web uploads go straight through.
- ◐ **3.6 Sealed Vault.** Recovery model decided 2026-11-01: recovery phrase + device approval
  (decisions §24). Split into the pieces of [`sealed-vault-design.md`](sealed-vault-design.md) §5:

  | # | Piece | Size | Status |
  |---|---|---|---|
  | 3.6a | Key bundle: X25519 key pair, Argon2id passphrase, 24-word recovery phrase (client + API) | M | ✅ 2026-11-01 |
  | 3.6b | Vault key wrapped per member, versioned, new version after removal | M | ✅ 2026-11-01 |
  | 3.6c | Client-side content encryption (memories, reflections; same field/AAD scheme) | S | ✅ 2026-11-01 |
  | 3.6d | Client-side media encryption + on-device thumbnails | L | ✅ 2026-11-01 (media policy: decisions §25) |
  | 3.6e | Device approval flow (QR) | M | ✅ 2026-11-01 |
  | 3.6f | On-device search index and export | M | ✅ 2026-11-01 |
  | 3.6g | Security review + external audit of the crypto | M + vendor | ◐ internal review ✅ and its High/Medium findings fixed 2026-11-08 ([`security-review-sealed-vault.md`](security-review-sealed-vault.md)); external audit ☐ before any paid launch |

  As built (3.6a–c):
  - **Crypto (client `lib/sealed.ts`):** audited libraries only (`@noble/curves`, `@noble/hashes`,
    `@noble/ciphers`, `@scure/bip39`, pinned). Secret key wrapped by Argon2id(passphrase) at the OWASP
    floor (19 MiB, t=2: 64 MiB took 3 s even in Node) and by HKDF(recovery phrase). Vault keys are
    sealed boxes (ephemeral X25519 + HKDF-SHA256 + AES-256-GCM) bound to vault, version and recipient.
    Content uses the server's AES-GCM layout and `id:field` AAD, so the client picks memory and
    reflection ids. Randomness on native comes from expo-crypto (`lib/cryptoRandom.ts`).
  - **API:** `V16__sealed_vaults.sql` (`vaults.encryption`, `user_key_bundles`, `vault_member_keys`;
    triggers stop a public key or a wrapped key ever changing). `/account/key-bundle` needs the account
    password (and MFA when on), so a stolen token can't plant a key. `/vaults/{id}/keys`: a new version
    must be wrapped for every active member at once, and only holders can share an existing one. Writing
    needs the current version (`409 SEALED_KEY_PENDING` / `STALE_KEY_VERSION`). Plaintext sent to a sealed
    vault is refused (`PLAINTEXT_IN_SEALED_VAULT`). Search, export and uploads answer `409
    UNAVAILABLE_IN_SEALED_VAULT`; the search backfill skips sealed memories. Closed time capsules don't
    return even their ciphertext. Account deletion removes the bundle and wrapped keys.
  - **Client:** Settings → Sealed Vault keys (set up with phrase confirmation, unlock, recover with the
    phrase, change passphrase, fingerprint); "Sealed" switch on a new shared vault; compose, edit, view,
    timeline, relive and reflections encrypt and decrypt on the device. Keys stay in the Keychain/Keystore
    (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) and are wiped on sign-out.
  - **Tests:** `SealedVaultIntegrationTest` (13), `src/lib/__tests__/sealed.test.ts` (6 round trips and
    tamper/replay checks).
  As built (3.6d–f):
  - **3.6d media:** files are encrypted on the device in 1 MiB AES-256-GCM chunks (`lib/sealedMedia.ts`:
    16-byte header with a per-file salt, HKDF per-file key bound to the memory, chunk counter and
    last-chunk flag in the nonce, so truncation and reordering fail). Streamed from disk both ways
    (`lib/sealedFiles.ts`), so large videos are never in memory whole. Photos get a 256 px thumbnail made
    with expo-image-manipulator, encrypted the same way, and uploaded through
    `/assets/{id}/sealed-thumbnail`. Server: `encryption_metadata = 'e2e:v1'`; size limits apply to the
    plaintext (`E2eFormats.mediaOverhead`); usable immediately with no scan; skipped by the scanner,
    the media worker and both backfills (`V17`). Viewing decrypts into the app cache; sign-out wipes it.
    No playback renditions: videos open the original through the share sheet.
  - **3.6e device approval:** the new device posts a one-time X25519 key and shows a QR
    (`lock-approve:v1:<id>:<fingerprint>`); an unlocked device scans it, refuses unless the server's copy
    of the request key has that exact fingerprint, then seals the account secret key to it. The new
    device collects it once and checks it against the account public key. Requests live 10 minutes, at
    most 5 at a time, deleted on collection or expiry (`device_approvals`, audit `DEVICE_APPROVED`).
  - **3.6f search and export:** a TypeScript port of the blind-index tokenizer (`lib/sealedSearch.ts`,
    same normalisation, terms and HMAC as `SearchTokenizer`; a test checks it against an independent
    HMAC). Tokens are computed on the device when a memory is saved and stored in the existing
    `memory_search_tokens` table; search sends per-word tokens to `POST /vaults/{id}/search`, so the
    words never leave the device. Export is built on the device in the server's `lock-export/v2` ZIP
    layout (fflate), handed to the share sheet and deleted afterwards.
  - **Tests:** `SealedMediaDevicesSearchIntegrationTest` (6), `src/lib/__tests__/sealedMediaSearch.test.ts` (7).
  - **Known limits:** sealed memories written before 3.6f have no tokens until their creator re-saves
    them (`PUT /memories/{id}/search-tokens` exists; no automatic re-index yet). Sealed exports build in
    memory per file, so a single file larger than the device's free memory would fail. Personal vaults stay server-side (sealed vaults are created as shared ones, even
    with no other members). ~~Offline drafts don't cover sealed vaults~~ (closed by 3.9: the encrypted body is queued). The
    server can't check that a member wrapped the right key for a newcomer; at worst that locks the
    newcomer out (design §3).

  As built (3.6g, internal review, 2026-11-08): full report in
  [`security-review-sealed-vault.md`](security-review-sealed-vault.md). 2 High, 2 Medium, 5 Low, 6 Info.
  - **Fixed:**
    - F3: the passphrase can't equal the account password (`requireDistinctPassphrase`).
    - F4: `sweepSealedCache()` at launch and sign-out; exports stream with no plaintext copy and delete
      their ZIP on failure; the player deletes decrypted media on close.
    - F7: a header-only (truncated) file is refused.
    - F8: the clipboard clears 60 s after copying the recovery phrase.
    - I1: out-of-range Argon2 parameters are refused. I2: `encryptFile` reads ahead instead of trusting
      the file size. I5: session tokens are stored `WHEN_UNLOCKED_THIS_DEVICE_ONLY`.
    - F1, in part: fingerprints are computed on the device, for yourself and per member.
  - **Open (format v2, for the external audit):**
    - F1: pin verified member keys and refuse unverified ones.
    - F2: authenticated key wraps (the server can currently plant a vault key it knows).
    - F5: reflection AAD should bind the memory and author. F6: media keys should bind the asset id.
    - I4: separate content, media and search subkeys.
    - F9: passphrase strength or a native Argon2 at 64 MiB.
  - **Tests:** `sealedGuards.test.ts` (2), an Argon2-range case in `sealed.test.ts`.

### 3.7 Sealed follow-ups · M · ✅ 2026-11-08
The three loose ends 3.6f left, all built:
- **Re-index older sealed memories.** `GET /vaults/{id}/search/unindexed` lists the caller's own
  memories with no device tokens; the device computes tokens under each memory's key version and sends
  them with `PUT /memories/{id}/search-tokens`. An empty token list marks the memory "no words" so it isn't
  offered again. It runs in the background once per session when a sealed vault opens
  (`reindexSealedVault`). `V18__sealed_reindex.sql` clears the old server-backfill skip rows for sealed
  memories, and the server backfill now leaves sealed vaults out by query. Closed capsules wait until they
  open.
- **Streaming sealed export.** Each original is downloaded encrypted, then decrypted and pushed into the
  ZIP one 1 MiB chunk at a time (`streamSealedAsset`). Memory use is bounded whatever the file size, and no
  plaintext copy is written to disk.
- **In-app playback.** `expo-video` plays sealed video and audio from the decrypted cache file inside
  the app (`MediaPlayer`), and the decrypted copy is deleted when the player closes. Server-side video
  and audio play their PLAYBACK rendition in the same player on native; on web they still open in a tab.
  It needs a new development build (native module). Sealed photos still open through the share sheet.
- **Tests:** `devicesReindexTheirOwnOlderMemories_untilEachHasTokensOrIsMarkedEmpty` and the updated
  backfill check in `SealedVaultIntegrationTest`. Streaming and playback use native file and video APIs,
  so they have no automated test. Check them on a device.

### 4.1 Minimalist UI redesign · S · ✅ 2026-11-08
- **Design system** (`client/src/theme`, `components/ui.tsx`):
  - Palette: warm paper neutrals with ink-coloured primary actions; one amber accent for links, focus
    and highlights; a matching dark theme.
  - Controls: pill buttons (primary, secondary, ghost, danger), filled inputs with a focus ring, cards
    with hairline borders.
  - Components: `Section`, `Group` and `Row` (settings-style lists), `Chip`, `Monogram`, `ProgressBar`,
    `LockMark`, `TextLink`.
- **Screens:**
  - Rebuilt: sign-in, home (greeting and vault list), vault timeline (filter chips), settings (grouped
    rows and storage card), memory detail (sections, reflections as a quiet thread).
  - Every other screen picks the design up through the shared components. Tertiary actions use the ghost
    style, and emoji status markers became plain text.
- **Not done:** custom fonts (system font only) and screenshots on a device.

---

### 3.8 Sealed format v2 · M–L · ✅ 2026-11-08
Fixes the review's two High findings and two of its Low findings, so the external audit sees one
protocol revision. Details and the remaining trust-on-first-use limit are in
[`security-review-sealed-vault.md`](security-review-sealed-vault.md).
- **Authenticated key wraps (review F2).**
  - Format byte `0x02`, same 93 bytes. The AES key comes from the ephemeral and the sender's static
    X25519 keys, with the sender's id and key in HKDF.
  - The server refuses new version-1 uploads (`LEGACY_KEY_FORMAT`). `V19` stores the wrapper's public key
    on each row, so copies stay verifiable after an account deletion.
  - Version-1 copies already stored open only up to the key version a device first saw for the vault.
- **Key pinning (review F1).**
  - `lib/keyPins.ts` pins each member's key on first sight, per account, in AsyncStorage.
  - A changed key blocks wrapping to it, accepting wraps verified with it, and creating a new version,
    until the user accepts it in Members (with a confirmation). Members can be marked "Verified in person".
  - The device refuses to share keys if the server lists a different key for the user's own account.
- **Reflections (review F5):** AAD `memoryId:reflectionId` + `reflection:v2:<authorId>`. Older ones still
  open.
- **Media (review F6):**
  - Header version 2; the file key's HKDF info includes the asset id, which the device now picks
    (optional `id` on `POST /memories/{id}/assets/upload`, sealed vaults only).
  - Thumbnails are bound the same way. Older files still open.
- **Tests:**
  - Client: `keyPins.test.ts` (4), `sealedBindings.test.ts` (2), an authenticated-wrap case in
    `sealed.test.ts`.
  - Server: `newWrapsMustBeAuthenticated_andCarryTheWrappersPublicKey`,
    `sealedUploadsMayChooseTheirAssetId_serverVaultsMayNot`.
- **Not done:** I4 (separate content, media and search subkeys). It would change every content format,
  so it waits for the auditor's view.

### 4.2 Upgrade to Expo SDK 58 · S · ✅ 2026-11-08
Closes follow-up F10.
- **Versions:** Expo 58.0.23, React Native 0.88, React 19.3, `expo-router` 58, Jest 30 with `jest-expo` 58.
  Every package matches `expo install --check`, and `expo-doctor` passes 20/20.
- **Lockfile:** regenerated. `npm ci` works again, and `decode-uri-component` (GHSA-qr28-fpjm-wq7f) is gone.
  `npm audit --omit=dev` lists only 5 moderate advisories, all in Expo CLI's build-time `glob`/`minimatch`.
- **Code changes:**
  - `FileHandle.readBytes`/`writeBytes` are async in SDK 58. Sealed file encryption, decryption and
    streaming now await them (which also keeps the UI responsive on big files); the ZIP writer uses
    `writeBytesSync`.
  - `web.output` is set to `"static"`, because SDK 58 defaults to `"server"`.
  - Removed a duplicate `eslint-config-expo` entry from `dependencies`.
  - One lint false positive (`AndroidImportance`, which is exported at runtime) is suppressed with a reason.
- **Checks:** type check, lint, 28 client tests, and a full web export (every route pre-renders).
- **Needs a new development build:** React Native 0.88, iOS scene life cycle (generated by prebuild).
- **CI:** Node `lts/*` meets the new minimum (22.13+).

---

### 1.7 Login lockout abuse + shared rate limits · M · ✅ 2026-11-08
Closes both known limits of 1.2.
- **Lockout per account and IP** (decisions §26). 5 wrong passwords lock out only the guessing IP for that
  account (15 min); 50 from all IPs together still stop a botnet. A stranger can no longer lock a known
  email out. A password reset clears every IP's count for the account. Re-authentication and MFA codes
  stay per account (they need a session).
- **Shared counters.** `RateLimiter` is now an interface with two stores:
  - `InMemoryRateLimiter`: development and tests.
  - `PostgresRateLimiter`: `V20__shared_rate_limits.sql`, one row per hit. A per-key advisory lock means
    concurrent instances can't both let the last attempt through. Writes run in their own transaction, so
    a failed login is counted even though the login rolls back. Rows are swept every 10 min.

  Chosen with `LOCK_RATE_LIMIT_STORE`. The `prod` profile refuses `memory`, and
  `production.env.example` sets `postgres`.
- **Tests:**
  - `RateLimitIntegrationTest`: the guessing IP is locked while the owner signs in elsewhere; a spray from
    50 IPs hits the backstop.
  - `SharedRateLimitIntegrationTest` (Postgres store): sliding window; 20 concurrent attempts let exactly
    5 through; prefix reset with LIKE escaping; sweep; a failed login is counted across the rollback.
  - `ProductionSecretsGuardTest`: refuses `memory`.

### 3.9 Sealed: passphrase strength, offline drafts, audit spec · M · ✅ 2026-11-08
- **Passphrase strength (review F9).** `passphraseStrength.ts` (no dictionary dependency):
  - Pool entropy, discounted for human choice, minus penalties for repeats, sequences, keyboard rows,
    common passwords, years, and the account's name or email.
  - Passphrases under 50 bits are refused in setup, recovery and change, both in the UI (live meter with
    a hint) and in `sealedVault.ts`.
  - A higher Argon2 cost stays a product call.
- **Offline sealed drafts** (3.6 known limit). Compose encrypts first. When offline, only the encrypted
  request body is queued (`createSealedDraft`), with the same memory id and Idempotency-Key. If a member
  left while the user was offline, the draft is re-encrypted under the newest key the device holds;
  otherwise it waits until the vault is opened. (Sealed media followed in 3.10.)
- **Protocol spec for the external audit.** [`sealed-vault-protocol.md`](sealed-vault-protocol.md):
  - every byte format, KDF label and AAD;
  - the device rules (pins, legacy ceiling, offline re-encryption);
  - the server checks, the known limits, and a map of the tests.
- **Tests:** `passphraseStrength.test.ts` (11), `sealedGuards.test.ts` (+1), `sealedOfflineDraft.test.ts` (2).

---

### 3.10 Sealed: offline and background media upload · S–M · ✅ 2026-11-08
Closes the last offline gap for sealed vaults; picked by the product owner over the other optional items.
- **Device.** Adding photos or videos to a sealed draft encrypts each file, and a photo's 256 px thumbnail,
  right away, while the vault key is in hand. Ciphertext goes into the persistent queue folder
  (`prepareSealedUpload`), and the queue (`uploadSealed` items) sends it now or when the network returns,
  surviving app restarts. No plaintext is stored: the plaintext thumbnail is deleted as soon as it is
  encrypted, and the picker file isn't copied. Web still uploads directly.
- **Safe retries.** The encryption is bound to the asset id, so a retry must reuse it.
  - `POST /memories/{id}/assets/upload` with the same client-chosen `id` now returns a fresh URL when the
    same memory, size, checksum and type retry an unfinished (`INITIATED`) upload.
  - A different file still gets `409 ASSET_EXISTS`. If that answer comes back because an earlier try
    already uploaded, the device just completes the asset (idempotent).
- **Failures.** Failed items show in the pending list as before. "Remove from this device" deletes their
  ciphertext.
- **Tests:**
  - Client: `sealedUploadQueue.test.ts` (2), `sealedUploadRetry.test.ts` (2).
  - Server: `sealedUploadsMayChooseTheirAssetId_serverVaultsMayNot`, extended with the retry and the
    different-file conflict.

---

### 3.11 Sealed protocol test vectors · S · ✅ 2026-11-08
Audit preparation, chosen by the product owner.
- **Vectors.** [`sealed-vault-test-vectors.json`](sealed-vault-test-vectors.json) has fixed inputs and
  outputs for every Sealed Vault format: keys and fingerprints, passphrase and recovery wraps, vault-key
  wraps v2 and v1, a content field, a v2 reflection, one- and two-chunk media, search tokens, and the
  device-approval box. They are generated with a seeded random source.
- **Two checks** (`protocolVectors.test.ts`):
  - The app's own crypto reproduces the file byte for byte.
  - An independent implementation on Node's `crypto` only, written from
    [`sealed-vault-protocol.md`](sealed-vault-protocol.md), opens or recomputes every vector, including
    Argon2id through `crypto.argon2Sync`.

  A one-byte change to the file fails the tests (checked). The spec gains §11 on how auditors use the
  vectors.
- **Two catches while building it:**
  - Since the SDK 58 upgrade (Jest 30), the test environment provides real Web Crypto. Existing tests that
    mock `expo-crypto` now draw real randomness, which is harmless for them. The vectors therefore seed
    `globalThis.crypto` directly.
  - The test loads Node built-ins with `require`, because the app's tsconfig deliberately has no Node
    globals.

---

### 5.1 Memory map · M · ✅ 2026-11-08
Requested by the product owner, who chose these options: positions pinned on the device, `expo-maps`, a
per-vault map with a list on web. Decision record: decisions §27.
- **Data.**
  - Optional `coordinates` per memory: `{latitude, longitude}` in the API, stored encrypted as
    `"lat,lng"` (6 decimals) with AAD `<memoryId>:coordinates`. In sealed vaults it is encrypted on the
    device; plaintext coordinates there get `PLAINTEXT_IN_SEALED_VAULT`.
  - `V21` adds `memories.coordinates_ct` and extends the immutability trigger, so a pin freezes when the
    memory locks.
  - The integrity hash covers coordinates only when present, as a labelled field at the end, so every
    existing proof stays valid.
- **Pinning (memory form).** "Use my location" (GPS, permission only while the app is in use), "Find
  ‘Where’ on the map" (the phone's geocoder, on request), and "Remove pin". Drafts only, like all content.
- **Map screen** (`vault/[id]/map`, "Map" in the vault header):
  - It loads the vault's memories and shows pinned ones on Apple Maps (iOS 17+) or Google Maps (Android).
    Tapping a marker opens the memory on Android and iOS 18+.
  - A list grouped by place sits under the map, for every platform; on web it is the whole view.
  - An opt-in "Place by ‘Where’" switch looks up unpinned memories' place names on the device for this
    session only (never stored), to cover memories locked before pins existed.
  - Closed time capsules never appear. Pinned memories show "See on the map".
- **Config.**
  - `expo-location` (when-in-use only, no background) and `expo-maps` plugins.
  - `client/app.config.ts` reads `GOOGLE_MAPS_ANDROID_API_KEY` from the environment, so no key is in the
    repo; iOS needs none.
  - Needs a new development build.
- **Tests:**
  - Server: `MemoryCoordinatesIntegrationTest` (round trip, encrypted at rest, validation, frozen after
    lock, integrity), and a sealed-vault case in `SealedVaultIntegrationTest`.
  - Client: `geo.test.ts` (3), a sealed coordinates binding case in `sealedBindings.test.ts`.
  - Web export confirmed free of the native maps module.
- **Not done (all three closed by 5.2):**
  - ~~Dropping a pin on the map~~.
  - ~~Clustering of many nearby pins~~.
  - ~~A map across all vaults~~.

---

### 4.3 Device test checklist + docs CI · S · ✅ 2026-11-08
- **Device test checklist.** [`device-test-checklist.md`](device-test-checklist.md) is a step-by-step
  manual check for an iPhone on iOS 18, one on iOS 17, and an Android phone. It covers what automated
  tests can't:
  - the build and the Maps key, and the SDK 58 shell;
  - the sign-in lockout;
  - Sealed keys: strength meter, clipboard, fingerprints, a simulated key change, member removal;
  - device approval;
  - offline sealed drafts and media, including checking that only `.lkm` files sit on disk;
  - playback and a large export, re-indexing;
  - every map feature, including iOS 17 and Android without a key.
  It's the script for the open "Device check" item.
- **Docs CI.** `tools/docs-check` (Mermaid 11.4.1 and jsdom, pinned, with its own lockfile) parses every
  Mermaid block in `docs/` with Mermaid itself. A new `docs` job in `.github/workflows/ci.yml` runs it,
  so a diagram that GitHub would show as an error box fails the build. Checked against a deliberately
  broken diagram (fails) and the current docs (13/13 pass).

### 5.2 Map: pin picker, clustering, all-vaults map · M · ✅ 2026-11-08
Closes the three "not done" items of 5.1.
- **Pick on the map** (`PinPicker`). A full-screen map with a fixed crosshair: pan the map under it, then
  "Pin here". It only needs camera-move events, so it works on iOS 17 too. On Android and iOS 18, tapping
  the map moves there. It isn't offered on web (no native map).
- **Clustering** (`clusterPoints` in `geo.ts`). Pins that would overlap are grouped on a zoom-dependent
  grid into one marker titled "N memories", reclustered when the integer zoom changes. Tapping a group
  zooms in two levels on it, and single pins keep their ids so markers don't flicker.
- **All-vaults map.** Home → "📍 Map of all memories" (`app/map.tsx`, loader `lib/mapData.ts`) shows
  every vault's memories on one map, with each list row labelled by its vault.
  - Sealed vaults are included only when this device's keys open them without asking. Otherwise they're
    listed under "Not included", with a link to unlock.
  - Nothing is decrypted on the server.
- **Refactor.** The map screen's body is now `MemoriesMapView`, shared by the vault and all-vaults maps.
- **Tests:** `geo.test.ts` (+1 clustering case), `mapData.test.ts` (2). The web export includes both map
  screens without the native maps module.

---

### 3.12 Sealed format v3: subkeys · M · ✅ 2026-11-22
Closes security review I4, chosen by the product owner to land before the external audit, so the
vendor reviews the final format.
- **Subkeys.** Each vault key yields `K_content`, `K_media` and `K_search` by HKDF
  (`"lock:subkey:<purpose>:v3"`), so no key serves two algorithms.
  - New content fields are encrypted under `K_content`.
  - Media uses header version 3 with `K_media`.
  - Search tokens use `K_search`.
- **Compatibility.** Data written earlier stays readable, as locked ciphertext can't be re-encrypted:
  - content falls back to the vault key, with the same AAD;
  - media versions 1 and 2 still open;
  - queries carry tokens under both search derivations, so older memories are still found.

  No server change: the 200 tokens per word allowed easily cover 4 per key version.
- **Spec and vectors.** `sealed-vault-protocol.md` gains §3.3, and §4–6 now describe v3 with the
  read-only legacy forms. `sealed-vault-test-vectors.json` was regenerated: only the content, media and
  search values changed. The independent Node verifier implements v3, and the file reproduces byte for
  byte on reruns.
- **Tests:** a v3/legacy case in `sealedBindings.test.ts` (v2 content and media still open), search
  derivations and legacy matching in `sealedMediaSearch.test.ts`, and the updated vectors.

### 3.13 Native Argon2 · S · ✅ 2026-11-22 (native build unverified)
Closes the rest of security review F9, chosen by the product owner.
- **Engine.** `react-native-libsodium` 1.7.0, pinned (`crypto_pwhash`, ARGON2ID13, through JSI), behind
  `lib/argon2.ts`. It's used only after a known-answer self-test shows it gives the same bytes as the JS
  engine (`@noble/hashes`). Otherwise, or on web and Expo Go, the JS engine runs, so a misbuilt native
  module can't lock anyone out. `argon2Native.web.ts` keeps libsodium's roughly 1 MB web build out of
  the web bundle (checked).
- **Cost.** New passphrases (setup, change, recovery) use 64 MiB / t=3 where native runs; otherwise
  the OWASP floor (19 MiB / t=2). The parameters are stored with each wrap, so a 64 MiB bundle also
  unlocks with the JS engine, just more slowly. The server already accepted up to 256 MiB / t=10.
  Existing passphrases keep their cost until changed, since re-wrapping needs the account password.
- **Risk.**
  - React Native Directory lists the library as untested on the New Architecture, which is the only
    architecture in RN 0.88; its README says its example app enables it.
  - The native build can't be compiled on this machine. The device checklist starts with a build check
    and a two-step back-out.
  - `expo-doctor` reports this warning, plus Expo patch releases since 2026-11-08 (`npx expo install
    --fix`).
- **Tests:** `argon2.test.ts` (4): a native engine that agrees is used and raises the cost; one that
  disagrees is rejected; a missing module falls back; a 64 MiB bundle unlocks with JS alone.

## Research-based roadmap: phases 6–8 (proposed 2026-11-22)

The current roadmap is nearly complete. This plan comes from market and standards research done on
2026-11-22 (sources listed at the end of this section).
- **Features:** every item is a proposal, waiting for a product decision. It replaces the earlier
  candidates list C1–C7, which is folded in below.
- **Invariants:** every item must keep Lock's guarantees.
  - Locked memories are immutable.
  - Sealed content is never plaintext on the server.
  - Non-members get 404.
  - The audit trail is append-only.
  - Domain events go through the outbox.

### What the research says, in short
- **Permanence is the promise, and also what users fear most.**
  - AT&T Photo Storage shut down on 2026-02-01 and deleted everything users hadn't exported, after an
    archive-request download of ZIPs.
  - Snapchat began deleting Memories over a 5 GB cap, and its exports lose capture dates and GPS.
  - The Library of Congress recommends open packaging (BagIt, ZIP) and open formats for anything meant
    to last.
- **"Permanent" encrypted data is a harvest-now, decrypt-later target.**
  - Signal (PQXDH, then its Triple Ratchet) and Apple iMessage (PQ3) have added ML-KEM next to X25519.
  - Cloudflare reports that most of its human traffic now uses hybrid post-quantum key exchange.
  - Lock's sealed vault keys are wrapped with X25519 alone, and memories are meant to outlive any
    classical-only crypto.
- **Digital inheritance has a clear model:**
  - Apple lets you name up to 5 Legacy Contacts, each with an access key plus a death certificate.
  - Everplans holds a waiting period the owner can cancel.
  - GoodTrust offers check-ins.
  - Under the US RUFADAA, adopted in 48 states plus DC, the platform's own tool takes precedence over a
    will. None of these services claims zero-knowledge storage, so a sealed design that works would set
    Lock apart.
- **Voice is the winning capture mode for life stories.**
  - Remento's model is speech to story with the original audio kept.
  - Storyworth added phone dictation and QR codes to recordings.
  - On-device speech engines (iOS 26 SpeechAnalyzer, Android on-device SpeechRecognizer) now have Expo
    wrappers, so transcripts can be made without sending audio anywhere.
- **Families need everyone to get in, privately.**
  - FamilyAlbum's 160+ interviews found that an app one grandparent can't use fails the whole family.
  - Tinybeans' email digest exists for exactly that grandparent.
  - Users ask for "parents only" versus "everyone" audiences and for family members to add photos.
  - Privacy, including keeping children's photos out of AI training, is a growing concern.
- **AI must not break encryption.**
  - Day One's AI features temporarily lift E2E unless they run on-device.
  - Ente runs face recognition and MobileCLIP semantic search on the device and syncs only encrypted
    embeddings. That's the pattern to copy, not cloud AI.
- **Rules apply soon:**
  - **EAA:** in force for in-scope consumer services since 2025-06-28. The technical standard is
    EN 301 549 / WCAG 2.1 AA. A French court ordered Carrefour's app fixed within 6 months.
  - **COPPA:** the amended rule needs full compliance from 2026-04-22: separate consent for third-party
    sharing, a written retention policy, and biometrics as personal information. That's relevant if
    children ever have accounts or are depicted in family vaults with face features (8.3).
- **Proof of preservation can be made independent of Lock.**
  - OpenTimestamps anchors a hash, never the file, in Bitcoin for free.
  - RFC 3161 tokens verify with `openssl ts`.
  - When WIPO closed its timestamp service in 2022, its tokens stayed valid because they were
    standalone artefacts.
- **Content Credentials (C2PA)** are now on by default for Pixel 10 photos, but re-encoding strips them,
  and 2026 research found forgery flaws. Lock keeps originals byte for byte, so it can preserve and show
  credentials, though not vouch for them.

### Phase 6: before public launch (trust, law, permanence) · ≈ 4–5 weeks

**6.1 Post-quantum hybrid vault-key wrap · P1 · M (4–6 days)**
- **What:**
  - Format v4 wraps vault keys with X25519 plus ML-KEM-768 (`@noble/post-quantum`, the same audited
    family as the current crypto): `ikm = X25519 shares ‖ ML-KEM shared secret`.
  - Each account bundle gains an ML-KEM public key, and its secret is wrapped like the X25519 secret.
  - Key pinning (3.8) covers both public keys.
  - Content and media stay AES-256-GCM, which is already quantum-resistant at 256 bits.
- **Why now:** sealed memories are meant to last decades, and doing it *before* the external audit (3.6g)
  avoids paying for two audits.
- **Server:** a new bundle column (immutable), a wrapped-key length check for v4 (1 + 32 + 1088 + 12 + 48
  bytes), and v2 rows stay readable. A Flyway migration.
- **Risks:** bigger rows (~1.1 KB per member per version); identity keys stay classical, as with Signal
  and Apple. That's acceptable, since forging identities only matters live.

> ✅ **Built 2026-11-29.**
> - **Format 4:** 1181 bytes, `0x04 ‖ eph ‖ kemCt ‖ nonce ‖ ct`, with `@noble/post-quantum` 0.4.1 pinned
>   (it shares `@noble/hashes` 1.8.0). The ML-KEM key pair is derived from the X25519 secret by HKDF, so
>   nothing new is stored or backed up.
> - **Server:** V22 adds `user_key_bundles.pq_public_key`, write-once by trigger, plus
>   `PUT /account/key-bundle/pq-public-key` for older bundles. Members' PQ keys appear in the key state;
>   formats 2 and 4 are accepted.
> - **Device:** publishes its own key on the next vault open and refuses a mismatched one. It wraps
>   format 4 when the recipient has a key, format 2 otherwise. A pinned PQ key that changes or vanishes
>   counts as a key change.
> - **Spec and vectors:** spec §3.4; a v4 vector verified by Node's own ML-KEM-768 (`crypto.decapsulate`);
>   earlier vectors unchanged.
> - **Tests:** `sealed.test.ts` (+2), `keyPins.test.ts` (+1), the v4 vector, and
>   `postQuantumKeysArePublishedOnce_andHybridWrapsAreAccepted`.

**6.2 Independent timestamps for the proof of preservation · P2 · M (3–5 days)**
- **What:** when a memory locks, its `content_hash` is stamped with OpenTimestamps (free, hash only, with
  a nonce) and with an RFC 3161 TSA (for example FreeTSA, plus a commercial backup).
- **How:** an outbox job; the proofs are stored append-only next to the memory. The OTS proof is upgraded
  after the Bitcoin confirmation, by a scheduled job.
- **Shown:** the integrity screen shows "independently timestamped" with downloadable `.ots` and `.tsr`
  files, which verify with standard tools even if Lock disappears.
- **Sealed vaults:** the hash is of ciphertext, so nothing leaks.

> ✅ **Built 2026-11-29.**
> - **Clients:** in-house OpenTimestamps and RFC 3161 clients in `timestamp/`, with no new dependency.
>   They're checked against the reference `ots` client (it parses the `.ots` exactly) and
>   `openssl ts -query -text`.
> - **Storage and job:** V23 `memory_timestamps`, frozen once COMPLETE. `TimestampHandler` runs on
>   `memory.locked`; `TimestampJob` every 10 min (SKIP LOCKED claims) requests stamps and upgrades OTS
>   proofs after `upgrade-after` (3 h).
> - **API and app:** `GET /memories/{id}/timestamps` and `…/{tsId}/proof`. The integrity card shows
>   "Independently timestamped" and can share each proof.
> - **Config:** `LOCK_TIMESTAMP_*`; off by default, on in `production.env.example`.
> - **Tests:** `TimestampIntegrationTest` (byte-accurate fake calendar and TSA: nonce commitment, upgrade
>   path, immutability, 404 for others) and `OpenTimestampsTest`.

**6.3 Open archive export and a continuity pledge · P2 · M (4–5 days)**
- **What:** export becomes a BagIt bag:
  - the original media byte for byte;
  - `manifest.json` plus a JSON Schema;
  - checksums and the timestamp proofs (6.2);
  - an offline `index.html` viewer that needs no Lock code.

  Dates and places are written into the manifest, so imports elsewhere keep them, unlike Snapchat's
  exports.
- **Also:** a yearly "your archive is ready" reminder (opt-in). A public continuity pledge commits to at
  least 12 months' notice and a final export, with nothing ever sold in a bankruptcy. That needs legal
  input. Sealed vaults: the archive is built on the device, as in 3.6f.

> ✅ **Export built 2026-11-29; pledge text waits for counsel.**
> - **Format:** `lock-export/v3` is a BagIt 1.0 bag, written by `export/BagWriter` on the server and
>   `lib/bag.ts` on the device: SHA-256 manifests, Payload-Oxum, a tag manifest.
> - **Payload `data/`:** `manifest.json` (now with `vaultName` and `proofs`), original media, timestamp
>   proofs (6.2), `schema/manifest.schema.json`, and `index.html`, an offline viewer that embeds the
>   manifest with `<` escaped.
> - **One viewer and schema:** the same files serve both paths, and a client test asserts the copies are
>   byte-for-byte identical.
> - **Checks:** validated with bagit-python; `ZipExportIntegrationTest` covers checksums, Oxum and a
>   `</script>` title; `bag.test.ts` (3).
> - **Not done:** the yearly "archive ready" reminder and the public continuity pledge (needs counsel).

**6.4 Accessibility conformance · P1 · M (4–6 days + external audit)**
- **What:** VoiceOver and TalkBack labels and order on every screen, Dynamic Type up to the largest
  sizes, contrast at AA in both themes, and 44 pt targets. The map list stays fully usable without the
  map.
- **Standard:** EN 301 549 v3.2.1, with 4.1.1 checks.
- **Why:** EAA scope applies once paid plans sell to EU consumers (microenterprises are exempt), and it's
  the right baseline regardless.
- **Done when:** an external audit report shows no AA failures, and an accessibility statement is in the
  app.

> ✅ **Code built 2026-11-29; external audit still open.**
> - **Contrast:** measured first, and the light theme failed AA: secondary text 3.9:1, links 4.5,
>   sealing and draft badges 2.9, placeholders about 2. Colours were deepened just enough to pass
>   (≥ 4.6:1 everywhere). `theme.test.ts` checks 48 text/surface pairs plus the button and alert pairs.
> - **Screen readers and motion:** button labels, card and row summaries, spoken state badges, headings,
>   alert errors, hidden decoration, 44 pt targets, and Reduce Motion support.
> - **Statement:** `docs/accessibility.md` and Settings → Accessibility (contact
>   accessibility@lock.app, to confirm).
> - **Still to do:** the external audit, and a VoiceOver/TalkBack pass on devices (device checklist §9).

**6.5 Children and family vaults · P1 · S–M (2–4 days) + legal**
- **Decision first (product + counsel):** are under-13 accounts allowed, or only adults capturing family
  memories? Recommended: adults only (an age gate at sign-up), with children only depicted.
- **If adults only:** neutral age screening, a written data-retention policy (now required by COPPA for
  any child data), no third-party advertising SDKs (already true), and a rule that 8.3 face features
  never run without the vault owner opting in.
- **If child accounts:** verifiable parental consent, separate consent for any third-party disclosure,
  and deletion on request. That's another M.

### Phase 7: growth (capture, sharing, inheritance) · ≈ 6–8 weeks

**7.1 Voice memories with on-device transcription · P2 · M (3–5 days)**
- **What:**
  - Record in the app (`expo-audio`).
  - Transcribe on the device: iOS 26 SpeechAnalyzer, falling back to SFSpeechRecognizer; Android's
    on-device recognizer.
  - Keep the original audio; the transcript becomes the memory's text, searchable (3.4 / 3.6f).
- **Sealed and offline:** audio is encrypted and queued offline (3.10); the transcript never leaves the
  device unencrypted.
- **Library:** pick after a spike, between `expo-speech-transcriber`, `@hzblj/expo-speech` and
  `expo-speech-recognition` (the most used). Fallback: no transcript, audio only.

**7.2 Photo EXIF: date, pin, and stripping · P2 · S (1–2 days)** (was C1)
- **What:** read EXIF on the device when a photo is picked. Offer "taken on <date> at <place>" to fill
  the memory's date and pin (5.1, encrypted).
- **Privacy:** strip EXIF GPS from the uploaded copy by default, so the location lives only in the
  encrypted field. A privacy gain.
- **Integrity note:** stripping changes the bytes before upload, before any hash is taken, so integrity
  isn't affected.

**7.3 Legacy contacts · P2 · L (6–10 days) + legal** (was C3)
- **What:**
  - Up to 5 contacts per vault.
  - A release path: a death report (certificate reviewed), or a missed-check-in switch (for example 3
    missed monthly check-ins).
  - A waiting period the owner can cancel from any device (default 30 days, as with Everplans), then
    read-only access to the chosen vaults.
  - Audit events and outbox notifications at each step.
- **Sealed vaults:** at setup the owner's device wraps the vault keys to the contact's key (format v4,
  6.1), but under an extra layer the server holds and releases only after the waiting period. The server
  alone can't decrypt; the contact alone can't before release. Needs a crypto design review (add it to
  the audit scope).
- **Law:** RUFADAA makes this platform tool take precedence, so wording and records need counsel.

**7.4 Vault roles and per-memory audience · P2 · M (3–4 days)** (was C5)
- **What:**
  - Roles: owner, contributor (add memories and photos) and viewer (read and reflect).
  - Per-memory audience: everyone, or a named subset ("parents only"), as families asked.
- **Sealed:** roles are enforced by the server; viewers still hold the key, which should be stated in the
  UI. A per-memory audience in a sealed vault needs per-audience keys: a sub-vault design, M+, and its
  own decision.
- **Invariant:** the audience of a locked memory can widen but never narrow below what was shared, so
  history stays honest.

**7.5 Gentle capture · P3 · S–M (2–3 days)**
- **What:**
  - An optional daily or weekly reminder at a time the user picks.
  - A rotating prompt library (life-story questions, gratitude, firsts).
  - "Today's photos and places" suggestions built on the device from the photo library.
- **No pressure:** streaks optional and off by default, since research shows they motivate some users
  and stress others. Prompts are local and never sent to the server.

**7.6 Search by place and date, trips and anniversaries · P3 · S (1–2 days)** (was C4)
- **What:**
  - Filter memories by map area and date range.
  - Automatic "trip" groups: memories pinned far from home within a few days.
  - Anniversary push notifications beyond "on this day".
- **Sealed:** filtering runs on the device on decrypted pins.

### Phase 8: delight (reach, discovery, keepsakes) · ≈ 7–9 weeks

**8.1 Ask a relative · P3 · M–L (5–8 days)**
- **What:** send a question to a relative by link or SMS; they answer by voice or text in the browser,
  with no install or account (the Remento and Storii pattern). The answer lands as a draft in the vault.
- **Server vaults:** a one-time upload link.
- **Sealed vaults:** the link carries a one-time key in the URL fragment, never sent to the server, and
  the browser encrypts before upload.
- **Safety:** links expire, can be used once, and are revocable; rate limits use 1.7.

**8.2 Private, expiring share links and an email digest · P3 · M (3–5 days)**
- **What:** read-only links to one memory or a collection, with an expiry, optional passcode, view
  counts and revocation. An opt-in weekly email digest serves members who won't install the app.
- **Sealed:** the key is in the link fragment, and digests show "new memory" without content.

**8.3 On-device semantic and people search · P3 · L (6–10 days)**
- **What:** MobileCLIP image embeddings and face clustering on the device (the Ente approach). Embeddings
  are encrypted with the media subkey (3.12) and synced, so other devices skip indexing. Search reads
  "the beach with the red umbrella" or a person's name.
- **Cost:** a model download of ~300 MB (opt-in, Wi-Fi only), and indexing while charging.
- **Constraints:** off by default; faces are biometric data, so this needs 6.5's policy and owner
  opt-in.

**8.4 Printed memory book · P3 · M (3–5 days)** (was C7)
- **What:** a PDF laid out on the device for a year, vault or selection, with photos, reflections, and a
  QR code to the voice original (7.1). A print partner integration follows later.
- **Sealed:** built on the device only.

**8.5 "On this day" widget · P3 · M (3–4 days)**
- **What:** iOS and Android home-screen widgets showing one memory from this day.
- **Constraints:** content only for server vaults or unlocked sealed vaults, and a privacy toggle to
  blur it.

**8.6 Passkey sign-in · P3 · M (3–5 days)** (was C6)
- **What:** WebAuthn on the server and platform passkeys on the device. Password plus TOTP stays as the
  fallback.
- **Constraint:** passkeys don't replace the Sealed Vault passphrase or recovery phrase, which protect a
  different secret.

**8.7 Content Credentials · P3 · S (1–2 days)**
- **What:** originals are stored byte for byte, so any C2PA manifest survives. Read it on the device and
  show "Content Credentials present: captured by <device>", with a caveat link. Never re-sign or vouch:
  2026 research found forgery and stripping problems.

### Considered and not recommended
- **Cloud AI on memories** (summaries, chat): it would break E2E for sealed vaults, as Day One's AI does.
  On-device only (7.1, 8.3).
- **Unlimited storage plans:** the AT&T shutdown and Google's 2021 reversal show they don't last. Keep
  quotas (3.2) honest and visible.
- **Streak-driven engagement by default:** it stresses part of the audience. Optional only (7.5).
- **Re-encrypting old memories into new formats:** it would break immutability and the integrity proof.
  New formats apply to new writes; old data stays readable (as 3.8, 3.12 and 6.1 do).

### Sources
- Competitors and market:
  - [Zapier: best journaling apps 2026](https://zapier.com/blog/best-journaling-apps/)
  - [Mindful Suite: 57 journaling apps compared](https://www.mindfulsuite.com/reviews/best-journaling-apps)
  - [EverMemory: StoryWorth vs Remento](https://evermemory.ai/en/blog/storyworth-vs-remento-vs-evermemory)
  - [Memory Murals: Remento vs StoryWorth](https://memorymurals.com/journal/remento-vs-storyworth)
  - [Memoir: best memoir apps 2026](https://memoir.bot/vs/best-memoir-apps-2026)
  - [Day One E2EE FAQ](https://dayoneapp.com/guides/day-one-sync/end-to-end-encryption-faq/)
  - [Day One AI features](https://dayoneapp.com/guides/ai-features/ai-features/)
- Family sharing:
  - [FamilyAlbum: best family photo apps 2026](https://blog.family-album.com/blog/the-best-family-photo-sharing-apps-in-2026-free-and-private-options-compared/)
  - [Memory Murals: FamilyAlbum vs Tinybeans](https://memorymurals.com/journal/familyalbum-vs-tinybeans)
  - [Tinybeans review 2026](https://momappreview.com/blog/tinybeans-review-2026)
- Digital legacy:
  - [Apple Digital Legacy](https://digital-legacy.apple.com/)
  - [Apple: access a deceased member's account](https://support.apple.com/en-us/102431)
  - [Eternal Vault: digital legacy tools 2026](https://eternalvault.app/blog/best-digital-legacy-planning-tools-2026/)
  - [PingVaults: digital legacy apps compared](https://www.pingvaults.com/en/blog/digital-legacy-apps)
  - [AARP: digital assets in your will](https://www.aarp.org/personal-technology/remember-digital-assets-in-your-will/)
- Post-quantum:
  - [Apple Security: iMessage PQ3](https://security.apple.com/blog/imessage-pq3/)
  - [Which messengers are quantum-safe](https://www.postquantumsecurity.org/publications/pqc_messengers.html)
  - [Post-quantum cryptography in 2026](https://shattered.io/post-quantum-cryptography-2026/)
- Permanence:
  - [Forbes: AT&T Photo Storage shutdown](https://www.forbes.com/sites/paulmonckton/2025/07/23/urgent-warning-att-users-risk-losing-photos-permanently-in-2026/)
  - [Android Police: AT&T shutdown](https://www.androidpolice.com/at-t-shutting-down-photo-storage-app/)
  - [Snapchat Memories cap](https://memories-export.com/september-2026-deadline/)
  - [Library of Congress: Recommended Formats Statement](https://www.loc.gov/preservation/resources/rfs/)
  - [LoC: Personal Digital Archiving](https://digitalpreservation.gov/personalarchiving/)
- Timestamping and provenance:
  - [OpenTimestamps](https://opentimestamps.org/)
  - [Starling Lab: time for trusted timestamping](https://dispatch.starlinglab.org/p/time-for-trusted-timestamping)
  - [C2PA 2.3 announcement](https://c2pa.org/the-c2pa-launches-content-credentials-2-3-and-celebrates-5-years-of-impact-across-the-digital-ecosystem/)
  - [C2PA adoption in 2026](https://www.softwareseni.com/c2pa-adoption-in-2026-hardware-platforms-and-verification-reality/)
- On-device AI and speech:
  - [Ente: machine learning](https://ente.com/ml/)
  - [Ente: magic search](https://ente.com/help/photos/features/search-and-discovery/magic-search)
  - [Callstack: Apple SpeechAnalyzer in React Native](https://www.callstack.com/blog/on-device-speech-transcription-with-apple-speechanalyzer)
  - [expo-speech-transcriber](https://github.com/DaveyEke/expo-speech-transcriber)
  - [Micdrop: speech to text in React Native 2026](https://micdrop.dev/blog/speech-to-text-react-native)
- Regulation:
  - [Level Access: European Accessibility Act](https://www.levelaccess.com/compliance-overview/european-accessibility-act-eaa/)
  - [Does the EAA apply to your app](https://auditsu.com/resources/european-accessibility-act-mobile-apps)
  - [Federal Register: COPPA rule 2025](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule)
  - [Finnegan: amended COPPA rule in effect](https://www.finnegan.com/en/insights/articles/coppas-amended-rule-is-now-in-full-effect-what-operators-need-to-know.html)
- Capture habits:
  - [Mindsera: journaling apps tested](https://mindsera.com/articles/best-journaling-apps-in-2026-12-tested-and-compared)
  - [HabitBox: gratitude apps and habit research](https://habitbox.app/blog/best-gratitude-journal-app)

Several of these are vendor or affiliate articles, noted as such in the research. Claims that drive a
decision (legal dates, crypto parameters) come from primary sources (Federal Register, Apple Security,
Library of Congress) or should be checked against them before building.

---

## Remaining work estimate (2026-11-29, after 6.1–6.4)

| Item | Type | Effort | Who | Blocked on |
|---|---|---|---|---|
| ~~Expo patch updates (Expo 58.1.0)~~ | Maintenance | ✅ done 2026-11-29 | | |
| ~~6.1 post-quantum wraps, 6.2 timestamps, 6.3 BagIt export, 6.4 accessibility (code)~~ | Features | ✅ done 2026-11-29 | | |
| Device check: [`device-test-checklist.md`](device-test-checklist.md) (now incl. format 4, timestamps, export viewer, VoiceOver/TalkBack) | Verification | S: 1½–2 days | Engineering | Xcode or Android Studio; a Google Maps key |
| 3.6g external crypto audit (format v4 spec + vectors ready) | Review | vendor time (+ 2–3 days to fix findings) | Security + vendor | Booking a vendor |
| 6.4 external accessibility audit (EN 301 549) | Review | vendor time (+ 2–3 days of fixes) | Accessibility auditor | Booking an auditor |
| 6.5 Children and family vaults | Feature | S–M + legal | Engineering + counsel | Counsel's decision (adults-only recommended) |
| 6.3 Continuity pledge text + yearly archive reminder | Docs + S | ½ day | Product + counsel | Counsel |
| F1 Branch protection on `main` (backend, client, docs jobs) | Manual | XS (10 min) | Repo admin | — |
| Production rollout (now incl. `LOCK_TIMESTAMP_*`) | Ops | XS–S (½–1 day) | Ops | A production environment |
| F8 Legal sign-off on Policy C | Decision | — (+ M if Policy A) | Counsel | Legal review |
| 3.6 pricing decision | Decision | — | Product | — |
| Phases 7–8 (7.1–8.7) | Features | ≈ 13–17 weeks | Engineering | Product choice |

**Engineering total:** 1½–2 days of device checks and fixes after the two external audits (about 1 week
together), plus 6.5 once counsel decides. Phases 7–8 only if chosen.

**Recommended next:**
1. Device check.
2. Book both audits (crypto and accessibility).
3. 6.5 after counsel's decision.
4. Pick the first phase 7 items: 7.1 voice memories and 7.2 photo EXIF are the cheapest wins.

---

## Follow-ups from finished work

Loose ends left by features marked ✅ above. Tick them off here; they are not tracked anywhere else.

| # | Task | From | Type | Before | Status |
|---|---|---|---|---|---|
| F1 | Enable branch protection on `main` requiring the `backend` and `client` CI checks | 0.2 | Manual (GitHub settings) | Now | ☐ needs a repo admin |
| F2 | Test `ClamAvScanner` against a real clamd: clean file, EICAR file, clamd stopped (asset must stay `PENDING_SCAN`) | 2.2 | Verification | Beta | ✅ `RealClamdIntegrationTest` (real clamd 1.4, runs when one answers on `LOCK_IT_CLAMD_PORT`) + `ClamdDownIntegrationTest` (always runs) |
| F3 | Raise clamd `StreamMaxLength` to ≥ 2 GB in production. Alert on `lock.scan.pending` growing | 2.2 | Infrastructure | Beta | ✅ 2026-11-01. `deploy/clamd.conf` (2100M) + `deploy/prometheus/lock-alerts.yml`: `LockScannerDown` (new `lock.scan.up` gauge, clamd PING every minute via `ScannerProbe`), `LockScanBacklogStuck` (new `lock.scan.oldest.age`), `LockScanBacklogGrowing`. `AlertRulesTest` checks every rule's metric is exported. Ops: load the rules in production Prometheus |
| F4 | Set `LOCK_SCAN_PROVIDER=clamav` in every `prod` deployment; the prod profile refuses to start without it | 2.2 | Infrastructure | Beta | ✅ 2026-11-01. Enforced by `ProductionSecretsGuard`; `deploy/production.env.example` is the deployment template, and `ProductionEnvTemplateTest` fails the build if a guarded variable is missing from it or a secret has a real value |
| F5 | Test the `S3ObjectStorage` calls (`read`, `write`, `quarantine`, deleting a missing derivative key, object lock) against MinIO | 2.1–2.3 | Verification | Beta | ✅ `S3ObjectStorageMinioTest` (runs when MinIO answers on `LOCK_IT_S3_ENDPOINT`), incl. signed-checksum rejection, governance retention and cold-tier tagging |
| F6 | Bucket lifecycle rule expiring `exports/` after ~8 days | 2.3 | Infrastructure | Beta | ✅ 2026-11-01. `deploy/apply-s3-lifecycle.sh` applies and verifies it; the API checks the live bucket at startup and every 6h (`LifecycleRuleCheck`, gauge `lock.storage.exports.lifecycle`, alert `LockExportLifecycleRuleMissing`). Tested against MinIO. Ops: run the script on the production bucket |
| F7 | Thumbnails for HEIC/HEIF and WebP originals | 2.1 | Feature · S–M | Launch | ✅ decoded by the 2.8 transcoder (ffmpeg) |
| F8 | Legal sign-off that Policy C satisfies erasure requests. If counsel wants Policy A, also purge the user's locked memories in shared vaults (decisions §14) | 2.5 | Decision (legal) | Launch | ☐ needs counsel |
| F9 | Store `user_agent` per refresh token, and add a client test runner for the token-refresh logic | 1.1 | Feature · S | Launch | ✅ V15 + `GET /auth/sessions`; Jest (`jest-expo`) with `src/api/__tests__/client.test.ts`, run in CI |
| F10 | Upgrade to Expo SDK 58. Dependabot #11 moved `expo-router` to 58 on SDK 57, which broke `npm ci` (peer conflict with `expo-constants` 57). Fixed 2026-11-08 by pinning `expo-router ~57.0.30`, as `expo install --check` expects, but that brings back `decode-uri-component` 0.2.2 (GHSA-qr28-fpjm-wq7f, a client-side DoS in URL decoding). The SDK upgrade removes both | 4.1 / deps | Maintenance · S | Launch | ✅ 2026-11-08 (roadmap 4.2): Expo 58.0.23, lockfile regenerated, advisory gone |

Notifications for rejected files, ready exports and account-deletion reminders are part of 2.7, not listed here.

---

## Open decisions (resolve before the blocked work)

| Decision | Blocks | Owner |
|---|---|---|
| ~~Account deletion policy (A/B/C, design §41)~~ Policy C, pending legal sign-off | 2.5 | Product + legal |
| ~~Can memories lock before malware scan completes?~~ No | 2.2 | Product |
| ~~Old content stays on old key version after member removal?~~ Yes (decisions §15) | 2.4 | Engineering |
| ~~Recovery model for Sealed Vault~~ Recovery phrase + device approval (decisions §24) | 3.6 | Product + security |
| ~~Sealed Vault web support~~ Native-first (decisions §24) | 3.6 | Product |
| ~~Sealed Vault: malware policy for media~~ Accepted unscanned, members-only risk (decisions §25) | 3.6d | Product |
| Sealed Vault: pricing tier (`sealed-vault-design.md` §6.4) | 3.6 launch | Product |
| ~~ShedLock vs `SKIP LOCKED` for the outbox~~ `SKIP LOCKED` | 1.3 | Engineering |
| Which phase 6–8 items to build, and in what order (recommended: 6.1 before the audit, then 6.4/6.5) | Phases 6–8 | Product |
| Under-13 accounts allowed, or adults only with children only depicted (recommended: adults only) | 6.5, 8.3 | Product + counsel |
| Continuity pledge wording (notice period, final export, no data sale in bankruptcy) | 6.3 | Product + counsel |
| Legacy contacts: release evidence (death certificate review vs check-in switch), waiting period, RUFADAA wording | 7.3 | Product + counsel |
| Per-memory audience in sealed vaults: per-audience sub-keys (M+) or server-side vaults only at first | 7.4 | Product + security |
| Face features at all (biometrics under COPPA/GDPR) and default off | 8.3 | Product + counsel |

---

## Changelog

| Date | Change |
|---|---|
| 2026-10-17 | First version, based on `decisions.md` "Still open" and a review of the code. |
| 2026-10-17 | Done: 0.1, 0.2 (branch protection still manual), 1.1, and the export half of 1.6. |
| 2026-10-17 | Done: 1.2, 1.3, 1.6, and the 1.4 prod startup guard. Next: 1.5 observability, then 1.4 KMS. |
| 2026-10-17 | Done: 1.4 (KMS + KEK rotation) and 1.5. **All of P1 is done.** Next: P2, starting with 2.1 thumbnails. |
| 2026-10-23 | Restored 0.1 and 0.2 on `main` (the PR #2 squash merge had dropped them: `backend/target/` was tracked again, `ci.yml` was missing, `mvnw` lost its executable bit). Also restored the dev-default constants in `ProductionSecretsGuard`, which PR #3 had blanked, so the prod guard works again. |
| 2026-10-23 | Done: 2.1, 2.2, 2.3, 2.4, 2.5 (Policy C). Next: 2.6 password reset. |
| 2026-10-23 | Added "Follow-ups from finished work" (F1–F9) so loose ends from finished features are tracked; widened 2.7 to cover the events 2.2/2.3/2.5 publish. |
| 2026-10-24 | Done: 2.6, 2.7, 2.8 (**all of P2**), 3.1–3.5, F2, F5, F7, F9. Partly: F3, F4, F6 (config written, needs applying in production). Open: 3.6 (design written, waits on the recovery decision), F1 (GitHub admin), F8 (legal). |
| 2026-11-01 | Done: F3 (scan alerts + `lock.scan.up`/`lock.scan.oldest.age` gauges), F4 (production env template, checked against the guard), F6 (lifecycle apply script + live bucket check). Added the remaining-work estimate. Open: F1 (GitHub admin), F8 (legal), 3.6 (decisions); production rollout of F3/F4/F6 config. |
| 2026-11-01 | Sealed Vault recovery model decided (decisions §24). 3.6 split into 3.6a–g; done: 3.6a (key bundle), 3.6b (member keys), 3.6c (device-encrypted content). Next: 3.6e device approval, 3.6f on-device search/export; 3.6d waits on the sealed-media malware decision. |
| 2026-11-01 | Sealed media policy decided (decisions §25). Done: 3.6d (device-encrypted media and thumbnails), 3.6e (QR device approval), 3.6f (on-device search tokens and export). Sealed Vault is feature-complete; 3.6g (external crypto audit) is next. |
| 2026-11-01 | Docs: added `docs/architecture.md` (as-built system, module, data, lifecycle, upload, event, encryption, device-approval and deployment diagrams, all Mermaid, render-checked); as-built notes in the design doc; decisions, sealed-vault design, README, deploy README and client AGENTS.md brought up to date. |
| 2026-11-08 | Done: 3.6g internal security review ([`security-review-sealed-vault.md`](security-review-sealed-vault.md)); fixed review findings F3, F4, F7, F8, I1, I2, I5 and part of F1. 3.7 sealed follow-ups (re-index older memories via `GET /vaults/{id}/search/unindexed` + V18, streaming export, in-app playback with `expo-video`). 4.1 minimalist UI redesign. Fixed `npm ci` by pinning `expo-router` to SDK 57 (F10 tracks the SDK 58 upgrade). Next: Sealed format v2 (review F1 pinning, F2 authenticated wraps), then the external audit. |
| 2026-11-08 | Done: 3.8 Sealed format v2 (authenticated key wraps + V19, key pinning with verify/accept in Members, bound reflections and media, client-chosen sealed asset ids); fixes security review F1, F2, F5, F6. 4.2 Expo SDK 58 upgrade (closes F10; async file handles, static web output). Next: device checks, then the external crypto audit. |
| 2026-11-08 | Done: 1.7 (lockout per account+IP with an account backstop, decisions §26; rate limits shared through Postgres, V20, `LOCK_RATE_LIMIT_STORE` required in prod). 3.9 (passphrase strength check for review F9, offline encrypted sealed drafts, `sealed-vault-protocol.md` for the audit). Next: device checks, then book the external audit. |
| 2026-11-08 | Done: 3.10 (sealed photos and videos encrypted before queueing, background upload with idempotent retries of client-chosen asset ids). The product owner deferred I4 (until the auditor's opinion), native Argon2 and branch protection. All code-fixable roadmap work is complete; next: device checks, then the external audit. |
| 2026-11-08 | Done: 3.11 (Sealed protocol test vectors in `docs/sealed-vault-test-vectors.json`, verified by the app and by an independent Node-crypto implementation; spec §11). The product owner again deferred I4, native Argon2, branch protection and the device checklist. |
| 2026-11-08 | Done: 5.1 memory map (encrypted per-memory coordinates + V21, GPS and on-device place lookup in the form, per-vault map on expo-maps with a place-grouped list, list-only on web; decisions §27). |
| 2026-11-08 | Done: 4.3 (device test checklist; CI `docs` job that parses every Mermaid diagram) and 5.2 (pin picker with a crosshair that works on iOS 17, pin clustering, all-vaults map that skips sealed vaults this device can't open). All decision-free work is complete. |
| 2026-11-22 | Done: 3.12 (Sealed format v3: content/media/search subkeys, legacy data readable, spec and vectors updated) and 3.13 (native Argon2 64 MiB / t=3 through react-native-libsodium after a self-test, JS fallback; native build unverified). Every security review finding is now fixed. Added Candidates C1–C7 for product review. |
| 2026-11-22 | Market, standards and regulation research; added the research-based roadmap, phases 6–8 (18 proposed items, sources listed), replacing candidates C1–C7. Recommended next: device check, then 6.1 (post-quantum hybrid wraps) before booking the external audit. |
| 2026-11-29 | Done: Expo patch updates (58.1.0); 6.1 hybrid post-quantum vault-key wraps (format v4, V22); 6.2 independent timestamps (OpenTimestamps + RFC 3161, V23, checked against `ots` and `openssl`); 6.3 BagIt archive export with offline viewer (validated with bagit-python); 6.4 accessibility in code (contrast fixed and tested, screen-reader labels, Reduce Motion, statement). Open: external crypto and accessibility audits, 6.5 (counsel), continuity pledge text (counsel). |
