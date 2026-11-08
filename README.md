# Lock

> **Some memories deserve to be permanent.**

Lock is a privacy-first memory preservation app. You capture a moment (photos, video, voice, a
thought, a feeling), **lock** it, and Lock preserves it: protected from casual deletion or
change, and there for you to **relive** later. Memories live in personal or shared vaults.

**Create → Lock → Preserve → Relive**

- Architecture as built, with diagrams: [`docs/architecture.md`](docs/architecture.md)
- Original design and rationale: [`docs/Lock_High_Level_Detailed_System_Design.md`](docs/Lock_High_Level_Detailed_System_Design.md)
- Sealed Vault (end-to-end encryption): [`docs/sealed-vault-design.md`](docs/sealed-vault-design.md)
- Feasibility and risks: [`docs/feasibility_analysis.txt`](docs/feasibility_analysis.txt)
- Decisions taken for the MVP: [`docs/decisions.md`](docs/decisions.md)
- Roadmap (features, effort, priority): [`docs/roadmap.md`](docs/roadmap.md)

## Repository layout

```
client/             Expo (React Native) app: iOS, Android and web
  src/app/          screens (Expo Router)
  src/api/          typed API client, direct-to-storage upload
  src/lib/          session, offline queue, push, and the Sealed Vault crypto (sealed*.ts, deviceApproval.ts)
backend/            Spring Boot 4 API (Java 21), modular monolith
  src/main/java/app/lock/
    identity/       register, login, JWT + rotating refresh tokens, password change and reset,
                    two-step verification (TOTP), Sealed Vault key bundles, device approval
    vault/          personal & shared vaults, invitations, membership, authorization,
                    sealed (end-to-end) vaults and per-member wrapped keys
    memory/         memory state machine, cooling-off, reflections, time capsules,
                    relive, integrity proof, delayed deletion, export
    media/          presigned direct uploads, verification, malware scanning, thumbnails,
                    playback renditions (ffmpeg), cold tier, storage lifecycle
    notification/   push notifications (Expo): devices, preferences, scheduled queue
    search/         blind-index search over encrypted memories
    quota/          storage quotas per plan
    email/          outgoing email (log or Postmark)
    export/         asynchronous ZIP export (manifest + original media)
    account/        account deletion (Policy C, 30-day grace)
    crypto/         envelope encryption (KEK → versioned vault keys → content), local or AWS KMS KEK;
                    shape checks for end-to-end encrypted payloads
    security/       rate limiting and login lockout
    observability/  request ids (metrics live next to the code they measure)
    audit/          append-only audit trail
    outbox/         transactional outbox + dispatcher (queue seam)
  src/main/resources/db/migration/   Flyway schema + immutability triggers
docs/               architecture (as built), original design, decisions, roadmap, sealed-vault design,
                    protocol spec + test vectors, security review, device test checklist
tools/docs-check/   CI check that every Mermaid diagram in docs/ parses
deploy/             production env template, clamd.conf, S3 lifecycle (+ apply script), Prometheus alerts
docker-compose.yml  Postgres + MinIO for local development
```

## Running locally

Requirements: JDK 21 and Node 20+. Docker is optional.

**1. API, no Docker** (embedded PostgreSQL + in-memory media; data is lost on exit, cooling-off is 2 minutes):

```bash
cd backend && ./mvnw spring-boot:test-run -Dspring-boot.run.main-class=app.lock.LocalDevApplication
```

**1. API, with Docker** (persistent Postgres + MinIO):

```bash
docker compose up -d                 # Postgres on :5432, MinIO on :9000 (console :9001)
cd backend && ./mvnw spring-boot:run
```

Either way the API is on <http://localhost:8080> (set `PORT` to change it), with docs at `/swagger-ui.html`.

**2. Client:**

```bash
cd client
npm install
cp .env.example .env.local           # set EXPO_PUBLIC_API_URL if the API is not on localhost:8080
npx expo start                       # press w for web, i for iOS simulator, a for Android
```

On a physical phone, use your computer's LAN IP in `EXPO_PUBLIC_API_URL`. The web client's origin
must be listed in `LOCK_CORS_ORIGINS` (defaults cover `localhost:8081` and `localhost:19006`).

## Tests and checks

```bash
cd backend && ./mvnw test                       # API
cd client && npx tsc --noEmit && npx expo lint && npx jest  # client
cd tools/docs-check && npm ci && npm run check               # docs: every Mermaid diagram parses
```

CI runs all three (`backend`, `client`, `docs` jobs). Things only a phone can show (maps, camera, GPS,
playback, big files) are covered by the manual [`docs/device-test-checklist.md`](docs/device-test-checklist.md).

The tests run against a real embedded PostgreSQL (no Docker), so the database immutability
triggers are tested too, not mocked. A few tests use real external tools and skip when they are
missing: `FfmpegTranscoderTest` (ffmpeg on the PATH), `S3ObjectStorageMinioTest` (MinIO at
`LOCK_IT_S3_ENDPOINT`, bucket `lock-media-it` with object lock) and `RealClamdIntegrationTest`
(clamd at `LOCK_IT_CLAMD_HOST`/`LOCK_IT_CLAMD_PORT`).

For a production deployment, start from `deploy/production.env.example` and the checklist in
[`deploy/README.md`](deploy/README.md).

## Core flow (API)

| Step | Call |
|---|---|
| Sign up (a personal vault is created automatically) | `POST /auth/register` |
| Renew the 15-minute access token (rotates the refresh token) | `POST /auth/refresh` |
| Sign out (revokes the refresh token) | `POST /auth/logout` |
| Second sign-in step when two-step verification is on (login returned `mfaRequired` + `mfaToken`) | `POST /auth/login/mfa` |
| Forgot password: email a reset link (always 202) / set a new password with it | `POST /auth/password-reset` / `POST /auth/password-reset/confirm` |
| Signed-in devices, with the client each identified as | `GET /auth/sessions` |
| Two-step verification: status, set up, confirm (returns recovery codes), new codes, turn off | `GET /account/mfa`, `POST /account/mfa/setup`, `/confirm`, `/recovery-codes`, `/disable` |
| Storage used against the plan's quota | `GET /account/storage` |
| Push: register / remove this device; notification preferences | `POST /devices`, `DELETE /devices`, `GET`/`PATCH /notification-preferences` |
| Create a draft memory | `POST /vaults/{vaultId}/memories` (optional `Idempotency-Key` header). Optional `coordinates: {latitude, longitude}` pins it on the vault's map; stored encrypted, frozen once locked |
| Edit the draft | `PATCH /memories/{id}` |
| Attach media | `POST /memories/{id}/assets/upload` → `PUT` bytes to the returned URL → `POST /assets/{assetId}/complete` (→ `PENDING_SCAN`, then `VERIFIED` once the malware scan passes, or `REJECTED`) |
| Show media | `GET /assets/{assetId}/download?variant=thumb\|preview\|playback` (falls back to the original when the rendition doesn't exist) |
| Lock (starts the cooling-off window; every asset must be scanned clean) | `POST /memories/{id}/lock` |
| Undo during cooling-off | `POST /memories/{id}/lock/cancel` |
| Timeline (paged; follow the `Next-Cursor` response header) | `GET /vaults/{vaultId}/memories?from=&to=&state=&limit=&cursor=` |
| Search a vault (every word must match; 3+ letters match as a prefix) | `GET /vaults/{vaultId}/search?q=` |
| Relive | `GET /memories/{id}/relive` |
| "On this day" | `GET /memories/on-this-day` |
| Add a reflection to a locked memory | `POST /memories/{id}/reflections` |
| Proof of preservation | `GET /memories/{id}/integrity` |
| Independent timestamps of the content hash (OpenTimestamps + RFC 3161), and their proof files (`.ots`, `.tsr`; verify with `ots verify` / `openssl ts -verify`) | `GET /memories/{id}/timestamps`, `GET /memories/{id}/timestamps/{tsId}/proof` |
| Deliberate deletion (re-auth, 30-day delay) | `POST /memories/{id}/deletion-request` / `DELETE` to cancel |
| Export a vault as JSON | `GET /vaults/{vaultId}/export` |
| Export a vault as a ZIP with original media (async, kept 7 days) | `POST /vaults/{vaultId}/exports` → poll `GET /exports/{id}` → `GET /exports/{id}/download` |
| Delete the account (re-auth, 30-day delay, Policy C) | `POST /account/deletion-request` / `GET` / `DELETE` to cancel |
| Shared vaults | `POST /vaults`, `POST /vaults/{id}/members`, `POST /invitations/{vaultId}/accept`, `POST /vaults/{id}/leave` |
| Sealed Vault keys (E2E, roadmap 3.6): create with the account password, read, new passphrase | `POST /account/key-bundle`, `GET /account/key-bundle`, `PUT /account/key-bundle/passphrase` |
| Sealed vault: create with `"encryption":"SEALED"`; read wrapped keys / add them for members. New copies must be authenticated: format 2, or format 4 (hybrid post-quantum) when the recipient has an ML-KEM key; format 1 gets `400 LEGACY_KEY_FORMAT`. Each copy comes back with `wrappedBy` and `wrappedByPublicKey`, and members with `pqPublicKey`. An older bundle publishes its ML-KEM-768 key once with `PUT /account/key-bundle/pq-public-key` | `POST /vaults`, `GET /vaults/{id}/keys`, `POST /vaults/{id}/keys/{version}` |
| Sealed media: the device may choose the asset id it encrypted for (optional `id` in the upload request; sealed vaults only). Repeating the same unfinished upload (same memory, size, checksum, type) returns a fresh URL; any other reuse is `409 ASSET_EXISTS` | `POST /memories/{id}/assets/upload` |
| Sealed vault content: send `id` + `sealed` (device-encrypted fields incl. optional `coordinates`, optional `searchTokens`) instead of plaintext; reflections send `id`, `keyVersion`, `sealedBody` | `POST /vaults/{vaultId}/memories`, `PATCH /memories/{id}`, `POST /memories/{id}/reflections` |
| Sealed media: the usual upload flow with device-encrypted bytes (no scan); then the device-made encrypted thumbnail | `POST /assets/{assetId}/sealed-thumbnail` → `PUT` → `POST /assets/{assetId}/sealed-thumbnail/complete` |
| Sealed search: per query word, blind tokens computed on the device; the creator can re-send a memory's tokens | `POST /vaults/{vaultId}/search`, `PUT /memories/{id}/search-tokens` |
| Sealed re-index: the caller's own memories that have no device tokens yet (written before on-device search) | `GET /vaults/{vaultId}/search/unindexed?limit=` |
| Approve a new device for Sealed Vault keys (QR): request, list, approve, collect once, cancel | `POST /account/device-approvals`, `GET`, `POST /{id}/approve`, `POST /{id}/collect`, `DELETE /{id}` |

There is deliberately no `DELETE /memories/{id}` for locked memories.

Once two-step verification is on, deletion requests (memory and account) and both exports need the
current code in an `X-MFA-Code` header. Uploads beyond the plan's quota are refused at presign time
with `413 QUOTA_EXCEEDED`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `LOCK_DB_URL` | `jdbc:postgresql://localhost:5432/lock` | PostgreSQL |
| `LOCK_JWT_SECRET` | dev value | HS256 signing key, base64, ≥ 32 bytes. **Set in production.** |
| `LOCK_CRYPTO_PROVIDER` | `local` | `local` (KEK from `LOCK_MASTER_KEY`) or `aws-kms` (KEK stays in AWS KMS; recommended for production) |
| `LOCK_MASTER_KEY` | dev value | Local key-encryption key, base64, 32 bytes. **Set in production** unless using `aws-kms`. |
| `LOCK_RETIRED_MASTER_KEYS` | — | Old local keys (comma-separated), used only to unwrap while vault keys are re-wrapped onto the current KEK |
| `LOCK_KMS_KEY_ID`, `LOCK_KMS_REGION` | — | KMS key ARN or `alias/...`, and its region, for `aws-kms` |
| `LOCK_COOLING_OFF` | `PT24H` | Cooling-off window before a lock becomes permanent |
| `LOCK_STORAGE_TYPE` | `s3` | `s3` (S3/MinIO/R2/B2) or `memory` (dev only; serves uploads at `/local-storage`) |
| `LOCK_CORS_ORIGINS` | `http://localhost:8081,http://localhost:19006` | Browser origins allowed to call the API |
| `LOCK_S3_ENDPOINT`, `LOCK_S3_BUCKET`, `LOCK_S3_ACCESS_KEY`, `LOCK_S3_SECRET_KEY` | MinIO defaults | Object storage |
| `LOCK_OBJECT_LOCK_YEARS` | `0` | Governance-mode retention applied to media when a memory locks |
| `LOCK_SCAN_PROVIDER` | `dev` | `clamav` (clamd sidecar) or `dev` (only detects the EICAR test file). **Set to `clamav` in production.** |
| `LOCK_CLAMAV_HOST`, `LOCK_CLAMAV_PORT` | `localhost`, `3310` | clamd address. Raise clamd's `StreamMaxLength` (default 100 MB) to cover the largest upload (2 GB video), or big videos stay `PENDING_SCAN` |
| `LOCK_MANAGEMENT_PORT` | — | Serve `/actuator/metrics` and `/actuator/prometheus` on this private port (they are refused on the app port). Alert rules: `deploy/prometheus/lock-alerts.yml` |
| `LOCK_LOG_FORMAT` | plain text | `ecs` or `logstash` for one JSON object per log line |
| `LOCK_FORWARD_HEADERS` | `none` | Set to `framework` behind a load balancer so rate limits see the real client IP |
| `GOOGLE_MAPS_ANDROID_API_KEY` (client build) | — | Google Maps key for the memory map on Android (`client/app.config.ts`; never commit it). Restrict it to the Maps SDK for Android, package `app.lock.client` and the signing SHA-1. iOS uses Apple Maps and needs no key. |
| `LOCK_RATE_LIMIT_STORE` | `memory` | `postgres` shares rate limits and login lockouts across every API instance (table `rate_limit_hits`). **Required in production**; the `prod` profile refuses `memory`. |
| `LOCK_EMAIL_PROVIDER` | `log` | `postmark` (set `LOCK_POSTMARK_TOKEN`, `LOCK_EMAIL_FROM`) or `log` (dev: nothing is sent). **Set in production.** |
| `LOCK_RESET_URL` | `http://localhost:8081/reset-password` | Client page that takes `?token=` from the password-reset email |
| `LOCK_PUSH_PROVIDER`, `LOCK_EXPO_ACCESS_TOKEN` | `log`, — | `expo` sends push notifications through Expo; `log` only logs titles |
| `LOCK_TRANSCODE_PROVIDER`, `LOCK_FFMPEG_PATH` | `none`, `ffmpeg` | `ffmpeg` makes playback MP4s of videos and audio and thumbnails of HEIC/WebP photos and videos |
| `LOCK_DEFAULT_PLAN` | `free` | Plan for users without one; limits in `lock.quota.plans` (free 5 GB, plus 200 GB, premium 2 TB) |
| `LOCK_TIMESTAMP_ENABLED` | `false` | Stamp each locked memory's content hash with independent services (roadmap 6.2); only the 32-byte hash is sent |
| `LOCK_TIMESTAMP_OTS_CALENDARS` | `https://a.pool.opentimestamps.org,https://b.pool.opentimestamps.org` | OpenTimestamps calendars (Bitcoin-anchored, free) |
| `LOCK_TIMESTAMP_TSA_URLS` | `https://freetsa.org/tsr` | RFC 3161 time-stamp authorities; add a commercial TSA for redundancy |
| `LOCK_COLD_TIER_ENABLED` | `false` | Tag originals of memories locked for over a year for the cold tier; needs the lifecycle rule in `deploy/s3-lifecycle.json` |
| `SPRING_PROFILES_ACTIVE` | — | `prod` refuses to start while the JWT secret, master key or S3 secret still has its dev default, or with the dev malware scanner or the log-only email sender |

## License

MIT
