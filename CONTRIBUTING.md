# Contributing to Lock

Thanks for helping. This guide covers local setup, the checks to run before a change, and how to test the memory map, which only shows on a phone.

Before you start a feature, read its entry in [`docs/roadmap.md`](docs/roadmap.md). Decisions already taken are in [`docs/decisions.md`](docs/decisions.md), and the architecture is in [`docs/architecture.md`](docs/architecture.md).

## 1. Start the API

```bash
docker compose up -d                 # from the repo root: Postgres on :5432, MinIO on :9000
cd backend && ./mvnw spring-boot:run
```

The API runs on <http://localhost:8080>. Swagger is at `/swagger-ui.html`. The backend has dev defaults, so you don't need to set any variables to run it locally.

## 2. Set up the client

The client needs **Node.js 22.13 or later**. Older versions make `expo lint` and the Expo CLI fail with
confusing errors. `client/.nvmrc` and `mcp/.nvmrc` pin it (`nvm use`), and `package.json` declares it in
`engines`.

npm 11 runs a package's install script only if it's approved. `client/package.json` approves exactly one,
`react-native-libsodium` (`allowScripts`), which unpacks its native build. When that package is updated,
approve the new version: `npm install-scripts approve react-native-libsodium`.

```bash
node -v                              # must be v22.13.0 or newer
cd client
npm install
cp .env.example .env.local
```

Set `EXPO_PUBLIC_API_URL` in `client/.env.local` for where you're running the app:

| Target | Value |
|---|---|
| iOS simulator, or web | `http://localhost:8080` |
| Android emulator | `http://10.0.2.2:8080` |
| Physical phone | `http://<your-computer-LAN-IP>:8080` |

## 3. Test the map on a device

The map is native only. Expo Go can't show it, and the web build shows the memory list instead of a map. That is by design (roadmap 5.1). To see the map, use a development build on an iOS or Android simulator or emulator.

### Variables

| Variable | Where | Needed for |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | `client/.env.local` | Everything |
| `GOOGLE_MAPS_ANDROID_API_KEY` | `client/.env.local`, or your shell | The map on **Android only**. iOS uses Apple Maps and needs no key. |

For Android, add your own key to `client/.env.local`:

```
GOOGLE_MAPS_ANDROID_API_KEY=<your-key>
```

Restrict the key to the Maps SDK for Android, the package `app.lock.client`, and your signing SHA-1. Never commit `.env.local` or a key.

### Steps

1. **Build and install the development client.** This generates the `ios/` and `android/` folders from `app.json`, including the `expo-maps` plugin.
   - iOS (needs Xcode and a simulator on iOS 17 or later): `npx expo run:ios`
   - Android (needs Android Studio and an emulator): `npx expo run:android`
2. **Start Metro:** `npx expo start --dev-client`, then open the dev build. It connects to the API on its own.
3. **Check the map.** Create a draft memory and tap **Use my location** or **Pick on the map**. Then open **Map** from a vault, or **📍 Map of all memories** from home. The pin should appear.

### Troubleshooting

- **The Android map is blank or errors.** The key is missing, wrong, or not restricted to the app's package and SHA-1. The key is read at build time, so after adding or changing it, run `npx expo prebuild --clean` and then `npx expo run:android`.
- **The web build shows only a list.** This is expected. Use a simulator or emulator.
- **A physical phone can't reach the API.** Use your computer's LAN IP in `EXPO_PUBLIC_API_URL`, not `localhost`, and restart Metro.
- **Pinning doesn't work in the simulator.** Location is simulated. In the iOS Simulator, use Features > Location to set a point.

## 4. Checks before you open a pull request

```bash
cd backend && ./mvnw test                                    # API
cd client && npx tsc --noEmit && npx expo lint && npx jest   # client
cd tools/docs-check && npm ci && npm run check               # docs: every Mermaid diagram parses
cd mcp && npm ci && npm test                                 # MCP server: build + in-memory MCP client tests
```

CI runs all four (`backend`, `client`, `docs`, `mcp` jobs).

**Changing the assistant API or the MCP server** (`backend/.../assistant/`, `mcp/`): keep
`mcp/src/lockApi.ts` in step with `AssistantController`, and update the diagrams in
[`docs/architecture.md`](docs/architecture.md) §11. Then run the end-to-end check against a local
backend. It creates a throwaway account, so never run it against real data:

```bash
cd backend && LOCK_STORAGE_TYPE=memory SERVER_PORT=8091 ./mvnw spring-boot:test-run   # embedded database
cd mcp && npm run build && LOCK_API_URL=http://localhost:8091 node scripts/e2e.mjs
```

Never add a tool that locks, deletes, exports, shares, changes an audience or touches account security
([`docs/mcp-integration.md`](docs/mcp-integration.md) §4).

Things only a phone can show, such as maps, camera, GPS, playback and large files, are covered by the manual [device test checklist](docs/device-test-checklist.md). If your change touches one of these, run the relevant items on a device.

## 5. Definition of done

Every feature in the roadmap must meet these:

- **Backend:** an integration test against embedded Postgres. Schema changes go in a new Flyway migration `V<n>__*.sql`. Never edit an existing migration.
- **Client:** `tsc`, `expo lint` and `jest` pass, and the screen works on web and on one native target.
- **Domain rules still hold:** locked content stays immutable, non-members get 404, and the audit trail is append-only.
- **Docs:** update the README API and config tables if endpoints or environment variables change. Update `docs/architecture.md` if the feature adds a module, table, event, job or external dependency.
- **Events:** new domain events go through the outbox (`OutboxPublisher`), not straight to a side effect.
- **Security check, after tests pass:**
  - `.gitignore` covers any new build output, env files, keys or logs. `git status` shows nothing that should be ignored.
  - No hard-coded secrets in the diff. Only dev defaults are allowed, using the `${ENV:default}` pattern.
  - No tokens, passwords or decrypted content in logs.
  - New endpoints have the right auth rule in `SecurityConfig`.

## 6. Commits

Write commit messages in the conventional style used in this repo, such as `feat(map): ...`, `fix(auth): ...` or `docs: ...`.

## 7. Security checks and repository settings

CI runs these on every pull request and weekly (roadmap 9.7):

| Check | Workflow | Fails when |
|---|---|---|
| Secret scanning of the whole git history (gitleaks 8.30.1, checksum-pinned) | `security.yml` → `secrets` | A key, token or password is committed. Allowlist: `.gitleaks.toml` (only the published protocol test vectors) |
| `npm audit --omit=dev --audit-level=high` for `client`, `mcp`, `tools/docs-check` | `security.yml` → `npm-audit` | A shipped dependency has a high or critical advisory |
| CodeQL, `security-extended` queries, Java and TypeScript | `codeql.yml` | Results appear under Security → Code scanning |
| Dependency updates (Maven, npm ×3, GitHub Actions), weekly and grouped | `.github/dependabot.yml` | — |

Run the secret scan locally before pushing: `gitleaks git --config .gitleaks.toml .` (`brew install gitleaks`).

**Security headers** are part of the code: the API sends a deny-all Content Security Policy, HSTS,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and a Permissions-Policy
(`SecurityConfig.apiHeaders`, tested by `SecurityHeadersIntegrationTest`). The web client's headers
are in `client/vercel.json`. If a new web feature is blocked, widen that policy narrowly and say why
in the pull request.

**One-time repository settings** (a repo admin does these on GitHub; they can't live in the code):

1. **Branch protection on `main`** (roadmap F1): Settings → Branches → Add rule, or with the GitHub CLI:
   ```bash
   gh api -X PUT repos/<owner>/<repo>/branches/main/protection --input - <<'JSON'
   {
     "required_status_checks": { "strict": true,
       "contexts": ["backend", "client", "docs", "mcp", "secrets", "npm-audit (client)", "npm-audit (mcp)", "npm-audit (tools/docs-check)"] },
     "enforce_admins": false,
     "required_pull_request_reviews": { "required_approving_review_count": 0 },
     "restrictions": null
   }
   JSON
   ```
2. **Secret scanning with push protection**: Settings → Code security → Secret scanning, then turn on
   Push protection.
3. **Dependabot alerts and security updates**: Settings → Code security.
4. **Code scanning**: `codeql.yml` uploads its results. For a private repository this needs GitHub code
   security.
