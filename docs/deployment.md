# Deploying Lock

_Written 2026-12-06. Vercel's container runtime and Daemons are in beta, so recheck the Vercel parts
before relying on them._

This guide answers where Lock can run, and whether it can run entirely on Vercel. The production
checklist (guarded variables, clamd limits, bucket lifecycle, alerts) stays in
[`deploy/README.md`](../deploy/README.md). The deployment shape is in [`architecture.md`](architecture.md) §9.

## Short answer: can it all run on Vercel?

**No, not entirely.** Three parts can't live on Vercel:

1. **Media storage.** Lock needs S3 with object lock, presigned PUT uploads with a signed checksum,
   object tags for the cold tier, and a bucket lifecycle rule. Vercel Blob has none of the object-lock
   retention, and the API speaks the S3 API. Keep an S3 bucket (AWS, or another provider with object lock).
2. **Key management.** In production the vault keys are wrapped by AWS KMS (`LOCK_CRYPTO_PROVIDER=aws-kms`).
3. **The iOS and Android apps.** These are built with EAS and shipped through the App Store and Google
   Play. Vercel only hosts the web client.

Email (Postmark) and push (Expo) are third-party services wherever you deploy.

**What can go on Vercel:**

| Part | On Vercel? | How | Maturity |
|---|---|---|---|
| Web client | ✅ Yes | Static Expo export | Stable. The build is verified locally (25 pages, 2.5 MB) |
| Database | ✅ Yes, through the Marketplace | Neon or Supabase Postgres, billed by Vercel | Stable |
| API (Spring Boot) | ⚠️ Possible | Container image as a Vercel Function, scheduling off | **Beta**, untested with Lock |
| Background jobs, outbox, malware scan | ⚠️ Possible | Same image as a Vercel Daemon, with clamd in the container | **Beta**, untested with Lock |
| Media storage, KMS | ❌ No | AWS S3 and AWS KMS | — |
| Native apps | ❌ No | EAS Build, App Store, Google Play | — |

**Recommendation:** put the web client on Vercel now (Part A). It's low risk and doesn't depend on the
backend's host. Whether the backend also goes on Vercel (Part B) or on a container host (see
"Other options") is an open decision.

**For a free hobby setup, follow "Free hobby deployment" next.** The Vercel backend in Part B doesn't
fit the free Hobby plan: an always-on 2 GiB worker uses up the Hobby Daemon quota (420 GB-hours of
memory a month) in about 9 days, and Vercel then stops it until the next month.

## Free hobby deployment (step by step)

Everything here is free for a personal project. The backend runs the same Docker stack as local
development, on one free VM. The web client goes on Vercel.

| Part | Free service | Free limit that matters |
|---|---|---|
| Web client | Vercel Hobby | Personal, non-commercial use only |
| API, worker, Postgres, media storage (MinIO), malware scan (clamd), HTTPS (Caddy) | Oracle Cloud Always Free, one ARM VM | 2 OCPU, 12 GB RAM, 200 GB disk in total. A card is needed to sign up, for verification |
| Hostnames | DuckDNS | Up to 5 free names |
| Password-reset email | Postmark developer plan | 100 emails a month |
| Push notifications | Expo push service | Free |
| Android app | EAS Build free plan, installed as an APK | A limited number of builds a month, in a slower queue |
| Map on Android (optional) | Google Maps SDK for Android | Free to use, but Google Cloud asks for a billing account |
| Key wrapping | Local master key (`LOCK_CRYPTO_PROVIDER=local`) instead of AWS KMS | You must back the key up yourself |

The ready-made files are in [`deploy/free-tier/`](../deploy/free-tier/): `docker-compose.yml`,
`Caddyfile` and `.env.example`. They haven't been run yet (Docker wasn't available when they were
written), so expect to fix small things on the first start.

**What you give up compared with a paid setup:** one machine and no failover, KMS replaced by a key
you guard yourself, no Prometheus alerts, no iOS App Store build, and object lock off
(`LOCK_OBJECT_LOCK_YEARS=0`).

### Step 1. Accounts

Create free accounts at GitHub (the code), Vercel, Oracle Cloud, DuckDNS, Postmark and Expo.

### Step 2. Create the VM on Oracle Cloud

1. **Compute → Instances → Create instance.**
2. **Image:** Ubuntu 24.04. **Shape:** Ampere `VM.Standard.A1.Flex` with **2 OCPUs and 12 GB**. That's the
   whole Always Free allowance.
3. **Boot volume:** 100 GB. Media is stored on this disk, and up to 200 GB is free.
4. **SSH key:** add your public key. Create the instance and note its **public IP**.
5. **Open ports 80 and 443.** Go to the instance's subnet → Security list → Add ingress rules for TCP 80
   and TCP 443 from `0.0.0.0/0`.
6. **Open them on the VM too.** Oracle's Ubuntu images block them in iptables by default:

   ```bash
   ssh ubuntu@<public-ip>
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```

If creation fails with "out of host capacity", try another availability domain or try again later.

**Idle reclaim:** Oracle may reclaim a free VM when CPU, network and memory all stay under 20% for 7
days. This stack usually keeps memory above that. To remove the risk, upgrade the account to Pay As You
Go. It stays free as long as you stay within the Always Free limits.

### Step 3. Two hostnames on DuckDNS

1. Sign in at duckdns.org and create two names, for example `yourname-api` and `yourname-s3`.
2. Set both to the VM's public IP.
3. Check from your computer: `nslookup yourname-api.duckdns.org` should return that IP.

The `-s3` name is where apps upload photos and videos directly. It has to be public too.

### Step 4. Install Docker and get the code

```bash
ssh ubuntu@<public-ip>
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
exit                                   # log out and back in so the group change applies
ssh ubuntu@<public-ip>
git clone <your-repo-url> lock
cd lock/deploy/free-tier
cp .env.example .env
```

### Step 5. Postmark for email

1. Create a server in Postmark and copy its **Server API token**.
2. Add a **Sender Signature** for the address you'll send from, and confirm it from your inbox.

### Step 6. Fill in `.env`

Edit `deploy/free-tier/.env` on the VM (`nano .env`):

- `API_HOST`, `S3_HOST`: your two DuckDNS names.
- `WEB_ORIGIN`: leave the placeholder for now. You'll get the Vercel URL in step 8.
- `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD`, `LOCK_JWT_SECRET`, `LOCK_MASTER_KEY`: run
  `openssl rand -base64 32` once for each.
- `LOCK_POSTMARK_TOKEN`, `LOCK_EMAIL_FROM`: from step 5.

**Copy `LOCK_MASTER_KEY` somewhere safe off the VM**, such as a password manager. Without it, no server
vault can be read again.

### Step 7. Start the backend

```bash
docker compose up -d --build           # the first build takes several minutes on the VM
docker compose logs -f api             # wait for "Started LockApplication"
```

Then check from your computer:

- `https://yourname-api.duckdns.org/actuator/health` returns `{"status":"UP"}`.
- `https://yourname-api.duckdns.org/swagger-ui.html` opens.

**If the API exits at once:** read the log. "Refusing to start with dev-default secrets" names the
variable that's still missing.

**The first scan is slow:** clamd downloads its virus definitions on first start, which takes a few
minutes. Uploads wait in `PENDING_SCAN` until then.

### Step 8. Web client on Vercel

1. In Vercel: **Add New → Project**, import the repository, and set **Root Directory** to `client`.
   `client/vercel.json` already sets the build command, the output folder and the routes with an id.
2. **Settings → General → Node.js Version:** 22.x or later.
3. **Settings → Environment Variables:** `EXPO_PUBLIC_API_URL` = `https://yourname-api.duckdns.org`.
4. Deploy and note the URL, for example `https://lock-yourname.vercel.app`.
5. Back on the VM, set `WEB_ORIGIN` in `.env` to that URL and apply it: `docker compose up -d`.

Check by opening a vault or memory page directly by its URL. If it shows "not found", see Part A, step 4.

### Step 9. Android app (free APK)

`client/eas.json` has a `preview` profile that builds an APK you install directly, with no Play Store.

```bash
cd client
npm i -g eas-cli
eas login
eas init                                # links the project to your Expo account
eas env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://yourname-api.duckdns.org --visibility plaintext
# Optional, for the map:
eas env:create --environment preview --name GOOGLE_MAPS_ANDROID_API_KEY --value <key> --visibility secret
eas build --platform android --profile preview
```

When the build finishes, open its link on your phone and install the APK.

### Step 10. iPhone

Installing on an iPhone through TestFlight or the App Store needs the paid Apple Developer Program.
The free options:

- **Use the web app in Safari**, and add it to the Home Screen. There's no native map on web.
- **Run it from a Mac with Xcode** on your own iPhone with a free Apple ID:
  `npx expo run:ios --device --configuration Release`. Apple's free signing expires after 7 days, so
  you reinstall it weekly.

### Step 11. Smoke test

1. Sign up on the web app, create a vault and a memory.
2. Add a photo. It should go from uploading to scanned, and get a thumbnail.
3. Lock the memory, and check that it seals after the cooling-off period.
4. On Android, pin a memory and open the map.
5. Use "Forgot password" and confirm the email arrives.

### Step 12. Backups and upkeep

Nightly database dump, kept for 14 days. Add it with `crontab -e` on the VM:

```cron
30 3 * * * cd ~/lock/deploy/free-tier && docker compose exec -T postgres pg_dump -U lock lock | gzip > ~/backups/lock-$(date +\%F).sql.gz && find ~/backups -name 'lock-*.sql.gz' -mtime +14 -delete
```

Run `mkdir -p ~/backups` once first.

- **Media** lives in the `lock_miniodata` Docker volume. Copy it off the VM from time to time.
- **Copy the backups off the VM** too, for example with `scp` to your computer. A backup on the same
  machine doesn't survive losing the VM.
- **Update** with `git pull && docker compose up -d --build`. Update the OS with
  `sudo apt update && sudo apt upgrade`.

## How Lock is put together

The backend is one Spring Boot app that does two jobs in the same process:

- **Serves the HTTP API** for the apps.
- **Runs background work:** the outbox dispatcher every 5 seconds, the seal, purge and upload-expiry
  jobs, push sending, malware scans, thumbnails and transcoding (ffmpeg), exports, timestamps and the
  cold-tier job. The full list is in [`architecture.md`](architecture.md) §6.

The background work only runs when `lock.scheduling-enabled` is true. Jobs claim work with
`SKIP LOCKED`, so several instances can run them safely. That is what makes the Vercel split below
possible: a serverless API with scheduling off, plus one always-on worker with scheduling on.

## Layout if you use Vercel for everything it can host

```mermaid
flowchart LR
    users([Members]) --> web
    phones([iOS / Android apps<br/>via EAS]) --> api
    subgraph vercel[Vercel]
        web["Web client<br/>static Expo export"]
        api["API<br/>container Function (beta)<br/>scheduling off"]
        worker["Worker<br/>Daemon (beta), always on<br/>scheduling on + clamd + ffmpeg"]
        pg[("Postgres<br/>Neon or Supabase<br/>via the Marketplace")]
    end
    subgraph aws[AWS]
        s3[("S3 bucket<br/>object lock + lifecycle")]
        kms["KMS<br/>key wrapping"]
    end
    web --> api
    api --> pg
    worker --> pg
    api --> s3
    worker --> s3
    api --> kms
    worker --> kms
    phones -- "presigned PUT / GET" --> s3
    web -- "presigned PUT / GET" --> s3
    worker --> postmark["Postmark email"]
    worker --> expo["Expo push"]
```

## Part A: web client on Vercel (recommended now)

The client is configured for a static web build (`app.json` sets `web.output` to `static`). Every route is
pre-rendered to an HTML file.

1. **Create the project.** In Vercel, import the Git repository and set **Root Directory** to `client`.
2. **Build settings:**
   - Framework preset: **Other**
   - Install command: `npm ci`
   - Build command: `npx expo export --platform web`
   - Output directory: `dist`
   - Node.js version: **22.x or later**. Expo SDK 58 needs Node 22.13 or later.
3. **Environment variable.** Set `EXPO_PUBLIC_API_URL` to the API's public URL, for example
   `https://api.example.com`. It's baked into the bundle at build time, so redeploy after changing it.
4. **Routes with an id.** The export writes dynamic routes as literal files, such as
   `vault/[id].html` and `memory/[id]/edit.html`. Vercel won't map `/vault/123` to them on its own.
   `client/vercel.json` holds these rewrites, along with the build settings above:

   ```json
   {
     "cleanUrls": true,
     "rewrites": [
       { "source": "/vault/:id/:page", "destination": "/vault/[id]/:page.html" },
       { "source": "/vault/:id", "destination": "/vault/[id].html" },
       { "source": "/memory/:id/:page", "destination": "/memory/[id]/:page.html" },
       { "source": "/memory/:id", "destination": "/memory/[id].html" }
     ]
   }
   ```

   Vercel serves real files before it applies rewrites, so `/vault/new` still serves `vault/new.html`.
   This file is **not tested yet**. On the first preview deployment, open a vault, a memory and a
   memory's edit page directly by URL. If the bracket names don't resolve, try `%5Bid%5D` in place of
   `[id]` in the destinations.
5. **Tell the API about the web origin.** On the API, set:
   - `LOCK_CORS_ORIGINS` to include the Vercel domain, such as `https://lock.example.com`.
   - `LOCK_RESET_URL` to `https://lock.example.com/reset-password`.
   - `LOCK_VERIFY_URL` to `https://lock.example.com/verify-email`.
6. **Custom domain.** Add it under Project → Domains.

What works on web and what doesn't is unchanged from local testing:

- The map screens show the place list instead of a map.
- Sealed vault keys are held in memory only and are lost on reload (decisions §24).

## Part B: backend on Vercel (beta, for discussion)

This path uses two Vercel features that are in public beta: container images for Functions, and
Daemons. It hasn't been tried with Lock. Treat it as a plan to prove on a staging project first.

### B1. Services outside Vercel

1. **S3 bucket** with object lock enabled. Apply the lifecycle with
   `deploy/apply-s3-lifecycle.sh <bucket>`. Give the API's credentials `s3:GetLifecycleConfiguration`.
2. **KMS key** for `LOCK_CRYPTO_PROVIDER=aws-kms`, and credentials that can encrypt and decrypt with it.
3. **Postmark** for email, and an **Expo access token** for push.

### B2. Database from the Vercel Marketplace

1. Add Neon (or Supabase) Postgres from the Marketplace and connect it to the project.
2. Use the **direct** (non-pooled) connection string for `LOCK_DB_URL`, in JDBC form:
   `jdbc:postgresql://<host>/<db>?sslmode=require`. Flyway migrations need a direct connection.
3. Set `LOCK_DB_USER` and `LOCK_DB_PASSWORD`.

### B3. API as a container Function

1. Point the API service at `backend/Dockerfile`. The image listens on 8080, so set `PORT=8080`.
2. Set every variable from `deploy/production.env.example`, with `SPRING_PROFILES_ACTIVE=prod`.
3. **Turn scheduling off** on the API so that no background job runs inside a Function that can be frozen
   or stopped. Spring reads `LOCK_SCHEDULINGENABLED=false` as `lock.scheduling-enabled=false`.
4. Set `LOCK_FORWARD_HEADERS=framework` so rate limits see the client's real IP behind Vercel's proxy.
5. Set `LOCK_RATE_LIMIT_STORE=postgres`. The `prod` profile requires it.

**What to expect:**

- A Function with no traffic for 5 minutes scales down. The next request starts a new JVM, so expect a
  cold start of several seconds.
- Normal Function duration limits apply. Lock fits them: media bytes go straight to S3, and long work
  (exports, transcoding) runs in the worker.

### B4. Worker as a Daemon

The worker runs the same application with scheduling on. It processes the outbox, runs every scheduled
job, scans uploads, and makes thumbnails and renditions. A Daemon can't receive inbound traffic, so clamd
must run **inside the same container** and be reached at `localhost:3310`.

1. **Image.** Add a worker Dockerfile. It should extend the API image with ClamAV, use
   `deploy/clamd.conf` (StreamMaxLength 2100M), and start `freshclam`, `clamd` and the API together.
   This file doesn't exist yet. Writing it is the first task if this path is chosen.
2. **Configuration.** Declare the daemon in `vercel.json` with a liveness probe on Spring's liveness
   endpoint:

   ```json
   {
     "daemons": {
       "worker": {
         "root": "backend/",
         "entrypoint": "Dockerfile.worker",
         "instances": { "iad1": 1 },
         "livenessProbe": { "httpGet": { "port": 8080, "path": "/actuator/health/liveness" }, "initialDelaySeconds": 120 },
         "terminationGracePeriodSeconds": 60
       }
     }
   }
   ```

   Pick the region that matches the database and the S3 bucket.
3. **Environment.** The same variables as the API, plus:
   - `LOCK_SCHEDULINGENABLED=true`
   - `LOCK_SCAN_PROVIDER=clamav`, `LOCK_CLAMAV_HOST=localhost`, `LOCK_CLAMAV_PORT=3310`
   - `LOCK_TRANSCODE_PROVIDER=ffmpeg`
4. **Memory.** Size the instance for the JVM plus clamd, which holds its signatures in memory. Plan for
   at least 3 GB and measure.

### B5. Known gaps on Vercel

- **Beta features.** Container Functions and Daemons can change before general availability.
- **Daemons run in production only.** Preview deployments have no worker, so uploads stay unscanned
  and the outbox doesn't drain there.
- **No autoscaling for Daemons** during the beta. Instance counts are set by hand.
- **Ephemeral storage.** clamd downloads its signatures again on every start, which slows the first
  scan after a restart.
- **Metrics.** Prometheus scrapes `/actuator/prometheus` on a private management port. Vercel doesn't
  expose one, so the alert rules in `deploy/prometheus/` need another path, such as pushing metrics.
- **Hobby quotas.** Hobby Daemons are limited to 1 or 2 GiB, with 5 Active CPU-hours and 420 GB-hours of
  memory a month per team. One always-on 2 GiB worker uses that up in about 9 days, and Vercel then
  stops it until the next month. This path needs Pro. For a free setup, use "Free hobby deployment".

## Part C: iOS and Android apps

The apps never run on Vercel.

1. Install EAS and log in: `npm i -g eas-cli`, then `eas login`.
2. Configure the project once: `eas build:configure`.
3. Store secrets in EAS, not the repo:
   - `EXPO_PUBLIC_API_URL`, the production API URL.
   - `GOOGLE_MAPS_ANDROID_API_KEY`, restricted to package `app.lock.client` and the release signing SHA-1.
4. Build: `eas build --platform ios` and `eas build --platform android`.
5. Submit: `eas submit --platform ios` and `eas submit --platform android`.

## Part D: AI assistants (MCP)

The assistant API (`/assistant/v1`) is part of the Lock API, so it deploys with the backend and
needs nothing extra on the host. The Lock MCP server (`mcp/`) **doesn't run on the Lock host**. Each
member runs it on their own computer, started by their MCP client (Claude Desktop, Claude Code, …).

1. **Members build it once:** `cd mcp && npm ci && npm run build` (Node 22.13 or later).
2. **They create a token** in the app (Settings → Assistants) and paste the configuration it shows into
   their MCP client, with `LOCK_API_URL` set to the public API address, for example
   `https://yourname-api.duckdns.org` on the free setup.
3. **HTTPS is required.** The server refuses plain `http` except for `localhost`, `127.0.0.1` and `10.0.2.2`.
4. **Photo previews are fetched straight from storage** through short-lived URLs, so the storage
   hostname (`S3_HOST` on the free setup) must be reachable over HTTPS. It already is, for the apps.
5. **Rate limits** are 120 requests a minute per token, shared across API instances when
   `LOCK_RATE_LIMIT_STORE=postgres`.

A hosted, remote connector (no local install, OAuth 2.1) is roadmap 12.3 and not built. Architecture
diagrams: [`architecture.md`](architecture.md) §11.

## Other options (to discuss)

These run the existing `backend/Dockerfile` as a normal long-running container, with clamd as a second
container next to it. They match the current design without the beta caveats. In every case the web
client can still go on Vercel (Part A).

| Option | Fit for Lock | Things to weigh |
|---|---|---|
| **AWS (ECS Fargate or App Runner)** | Closest to the design: S3, KMS and Postgres (RDS) in one account, private networking to clamd | Most setup work |
| **Fly.io** | Long-running containers, clamd as a second process or app on the private network | Postgres and S3 still separate |
| **Render or Railway** | Simple container hosting with private networking for clamd | Check memory limits for JVM plus clamd |

Questions to settle before choosing:

1. Do we need preview environments with working uploads? That rules out Daemons during the beta.
2. Which region must user data stay in?
3. Do we need the Prometheus alerts from day one?
4. What monthly budget fits the beta?

## Checklist before going live

- [ ] Every variable in `deploy/production.env.example` set, with `SPRING_PROFILES_ACTIVE=prod`. The
      API refuses to start with dev secrets.
- [ ] S3 bucket with object lock, lifecycle applied (`deploy/apply-s3-lifecycle.sh`).
- [ ] KMS key and credentials in place.
- [ ] clamd running with `deploy/clamd.conf`.
- [ ] `LOCK_CORS_ORIGINS`, `LOCK_RESET_URL` and `LOCK_VERIFY_URL` point at the real web domain.
- [ ] Repository security settings are on (CONTRIBUTING §7): branch protection, secret scanning with push protection, Dependabot alerts.
- [ ] Exactly the worker runs with scheduling on (or every instance, on a container host).
- [ ] Alerts from `deploy/prometheus/lock-alerts.yml`, or a replacement, are live.
- [ ] The device checklist ([`device-test-checklist.md`](device-test-checklist.md)) passes on the release builds.

## Sources (checked 2026-12-06)

- Vercel runtimes: https://vercel.com/docs/functions/runtimes
- Vercel container runtime: https://vercel.com/docs/functions/runtimes/container
- Vercel container images: https://vercel.com/docs/functions/container-images
- Vercel Daemons: https://vercel.com/docs/daemons
- Vercel background workers: https://vercel.com/docs/background-workers
- Vercel announcement (October 2026): https://vercel.com/blog/backends-on-vercel-python-containers-and-daemons
- Vercel Blob: https://vercel.com/docs/vercel-blob
- Vercel cron limits: https://vercel.com/docs/cron-jobs/usage-and-pricing
- Vercel Daemons limits (Hobby quotas): https://vercel.com/docs/daemons/limits
- Oracle Cloud Always Free resources: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- Oracle Cloud Free Tier FAQ (idle reclaim): https://www.oracle.com/cloud/free/faq/
- ClamAV multi-arch Debian images: https://blog.clamav.net/2024/01/clamav-debian-multi-arch-docker-images.html
- Backblaze B2 S3 API (checked, not used: checksum support unclear): https://www.backblaze.com/docs/cloud-storage-s3-compatible-api
- Cloudflare R2 S3 API (checked, not used: checksum on HEAD unconfirmed): https://developers.cloudflare.com/r2/api/s3/api/
