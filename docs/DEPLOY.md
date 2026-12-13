# Deploying IQRA

A runbook for putting IQRA on the internet, keeping it backed up, and installing it on phones. It is written for one person who has never deployed this and likes point-and-click hosts. No Docker, no Kubernetes, nothing to learn beyond a dashboard and a few variables.

**What was tested and what was not.** The build, the start command, the web app serving, the nightly snapshots, `backup` and `restore` were all run for real (on Windows, Node 22). I could not test any hosting dashboard, so button names below (Railway, Render, PWABuilder, UptimeRobot) are from memory and may have moved: follow the idea, and check the platform's own docs when a label differs. Steps that depend on a platform feature I could not verify are marked **(unverified)**.

Contents: [1. What hosting IQRA needs](#1-what-hosting-iqra-needs) · [2. Railway, step by step](#2-recommended-railway-step-by-step) · [3. Other hosts](#3-other-hosts) · [4. Push notification keys](#4-push-notification-keys-vapid) · [5. Backups and restoring](#5-backups-and-restoring) · [6. Upgrading](#6-upgrading) · [7. Monitoring](#7-monitoring) · [8. Android and iPhone](#8-android-and-iphone) · [9. Pre-launch checklist](#9-pre-launch-checklist) · [10. If something is wrong](#10-if-something-is-wrong)

---

## 1. What hosting IQRA needs

IQRA is one Node process that serves both the API and the web app, and it keeps all its data in one SQLite file. So the host must give you exactly three things:

1. **A Node 22 process that stays running** (built with `pnpm install --frozen-lockfile && pnpm build`, started with `pnpm start`).
2. **One persistent disk** (a "volume") mounted at `/data`, holding the database and its nightly snapshots. Without it, every redeploy wipes the data.
3. **HTTPS** on a domain (the phone app and the login cookie need it). Every host below gives this for free.

**Why not Vercel?** Vercel runs short-lived serverless functions and has no persistent disk, so there is nowhere to keep a SQLite file. It is the wrong shape for this app. (It could host the static web pages alone, but then the API would sit on another origin and cookies and the installable app would get harder. We deliberately serve everything from one origin.) Vercel-style hosts that run a normal long-lived process with a disk, such as Railway, are the closest thing and are what this runbook uses.

**Cost** (about, and prices change, so check each pricing page before you commit): Railway Hobby is roughly US$5 a month including usage; Render Starter is US$7 a month plus roughly US$0.25 per GB of disk. A tuition centre's database is a few megabytes, so 1 GB of disk is plenty.

Do not run more than one copy of the app at once. SQLite has a single writer, and the volume can only be attached to one copy anyway.

---

## 2. Recommended: Railway, step by step

1. **Put the code on GitHub** (a private repository is best). Railway builds from it, and every push to the connected branch redeploys.
2. **Create the project.** Sign in at railway.com with GitHub, choose *New Project*, then *Deploy from GitHub repo*, and pick the repository.
3. **Build and start commands.** The repo contains `railway.json`, which sets them. After the first build open the service's *Settings* and confirm:

   | Setting | Value |
   |---|---|
   | Build command | `pnpm install --frozen-lockfile && pnpm build` |
   | Start command | `pnpm start` |
   | Healthcheck path | `/healthz` |
   | Restart policy | On failure |

   If Railway did not pick up `railway.json`, type those values into the dashboard instead; they are the same thing. The Node version comes from `.nvmrc` (22). `railway.json` does not create the volume (its published schema has no volume setting), so the next step is done by hand.
4. **Add a Volume** and attach it to the service with **mount path `/data`**. (On the project canvas: right-click or *New*, then *Volume*. The button name may differ: see Railway's Volumes docs.) **Do this before you put real data in.** To prove it works: after the first sign-in, create a test student, redeploy, and check the student is still there.
5. **Set the variables** (service, *Variables* tab; the full list is in the table below). The minimum:

   ```
   NODE_ENV=production
   DATABASE_PATH=/data/iqra.db
   BACKUP_DIR=/data/backups
   TRUST_PROXY=true
   INITIAL_OWNER_NAME=<the owner's name>
   INITIAL_OWNER_PHONE=<10-digit mobile number>
   ```

   Leave `PORT` alone: Railway sets it. Add `PUBLIC_URL` and the VAPID keys in steps 6 and 7.
6. **Generate a domain.** Service *Settings*, *Networking*, *Generate Domain*. You get an `https://something.up.railway.app` address. Now add `PUBLIC_URL=https://<that address>` as a variable (no trailing slash) and apply the change so the service redeploys.
7. **Add the push keys** (section 4), if you want notifications.
8. **First sign-in.** Open the service's deploy logs (not the build logs) and find the box that looks like this:

   ```
   IQRA: first owner account created
   Name:            <name>
   Login ID:        <phone>
   Temp password:   <password>
   ```

   Open your domain, sign in with that login ID and temporary password, and choose a new password when asked. The temporary password sits in the platform logs, so change it straight away: once changed, it is useless.
9. **Remove `INITIAL_OWNER_NAME` and `INITIAL_OWNER_PHONE`** from the variables. They only matter on the first boot (nothing happens once an owner exists), but they should not stay there.
10. **Custom domain** (optional). *Networking*, *Custom Domain*, type your domain, and add the DNS record Railway shows you at your domain registrar. HTTPS is issued automatically. Then change `PUBLIC_URL` to the new address. The old `.up.railway.app` address keeps working.

### Every variable

These are all the variables the server reads (`apps/server/src/config.ts`). Boolean variables accept `true`, `false`, `1` or `0`.

| Variable | Default | What it does |
|---|---|---|
| `NODE_ENV` | `development` | Set `production` in production: it makes the login cookie HTTPS-only and turns on the HSTS header. |
| `PORT` | `8787` | Port to listen on. Railway and Render set it for you. |
| `DATABASE_PATH` | `./data/iqra.db` | The SQLite file. Use `/data/iqra.db` so it lives on the volume. |
| `BACKUP_DIR` | a `backups` folder beside the database | Where nightly snapshots go. Use `/data/backups`. |
| `WEB_DIST` | `apps/web/dist`, found automatically | The built web app. Leave unset. |
| `PUBLIC_URL` | none | Your site's address, `https://<domain>`. Used by the check that rejects form posts coming from other websites. |
| `TRUST_PROXY` | `false` | Set `true` behind Railway, Render or Caddy so the login rate limit sees each visitor's real address instead of the proxy's. Never `true` if the app is reachable directly without a proxy. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | none | Push notification keys (section 4). Without them notifications are simply off. |
| `VAPID_SUBJECT` | `mailto:admin@example.com` | A contact address for the push services. Use `mailto:` plus your real email. |
| `ANDROID_PACKAGE`, `ANDROID_SHA256` | none | For the Android app (section 8). Both must be set, or `/.well-known/assetlinks.json` answers 404. |
| `INITIAL_OWNER_NAME`, `INITIAL_OWNER_PHONE` | none | Creates the first owner on first boot only (section 2, steps 8 and 9). The phone number becomes the login ID. |
| `LOG_REQUESTS` | on (off in tests) | One log line per request. Set `false` to quiet the logs. |

The build installs its tools (Vite, TypeScript, tsup) as normal dependencies. I checked that pnpm 11 installs them even when `NODE_ENV=production` is set, so setting that variable does not break the build.

---

## 3. Other hosts

All three needs from section 1 apply. Same build command, same start command, same variables.

| Host | How | Disk | HTTPS |
|---|---|---|---|
| **Railway** (recommended) | section 2 | a Volume at `/data` | included |
| **Render** | *New*, *Web Service*, connect the repo, runtime *Node*. Build `pnpm install --frozen-lockfile && pnpm build`, start `pnpm start`, health check path `/healthz`. Choose a paid instance (a persistent disk is not available on the free tier). Under *Advanced* add a **Disk** at mount path `/data`. Set the same variables. Render reads the Node version from `.nvmrc`; if it does not, set `NODE_VERSION=22`. **(unverified)** | Disk at `/data` | included |
| **A small VPS** (any provider) | Install Node 22, run `corepack enable`, clone the repo, build, run under systemd (below) behind Caddy. | the server's own disk (make sure it is backed up by the provider, and still download backups, section 5) | Caddy gets and renews certificates by itself |

Render's disk means one copy of the app and a short pause during each deploy. That is fine here.

### VPS in five steps

1. `git clone <your repo> /opt/iqra && cd /opt/iqra && pnpm install --frozen-lockfile && pnpm build`
2. Put the variables in `/etc/iqra.env`, one `NAME=value` per line (`DATABASE_PATH=/var/lib/iqra/iqra.db`, `BACKUP_DIR=/var/lib/iqra/backups`, `PORT=8787`, `NODE_ENV=production`, `TRUST_PROXY=true`, `PUBLIC_URL=https://...`, and the rest from the table).
3. `/etc/systemd/system/iqra.service` (run `which node` and fix the path if it differs):

   ```ini
   [Unit]
   Description=IQRA
   After=network.target

   [Service]
   User=iqra
   WorkingDirectory=/opt/iqra/apps/server
   EnvironmentFile=/etc/iqra.env
   ExecStart=/usr/bin/node dist/index.js
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

   Create the user and folder first (`useradd --system iqra`, `mkdir -p /var/lib/iqra`, `chown iqra /var/lib/iqra`), then `systemctl enable --now iqra`. pm2 works too (`pm2 start dist/index.js --name iqra` inside `apps/server`, then `pm2 save` and `pm2 startup`); give it the same variables.
4. Caddy (`/etc/caddy/Caddyfile`), after pointing your domain's DNS at the server:

   ```
   iqra.example.com {
     reverse_proxy localhost:8787
   }
   ```

   then `systemctl reload caddy`.
5. To upgrade: `git pull && pnpm install --frozen-lockfile && pnpm build && systemctl restart iqra`.

---

## 4. Push notification keys (VAPID)

Notifications (fee reminders, notices) need a key pair. Generate it once, on your own computer, in the repo folder:

```
pnpm --filter @iqra/server cli vapid
```

It prints two lines:

```
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
```

Add both as variables on the host (and set `VAPID_SUBJECT=mailto:<your email>`), then redeploy. Keep the pair in your password manager. **Do not generate a new pair later**: phones that subscribed under the old key stop receiving notifications until they subscribe again. The private key is a secret: never commit it.

---

## 5. Backups and restoring

### What exists

| What | Where | When | Kept |
|---|---|---|---|
| **Nightly snapshot** `daily-YYYY-MM-DD.db` | `/data/backups` (the `BACKUP_DIR`) | At boot and every 30 minutes the server checks whether today's file (India date) exists, and takes it if not. So one per day, shortly after midnight IST. | newest 14 |
| **Pre-migration snapshot** `pre-migrate-<time>.db` | same folder | Just before an upgrade changes the database structure (not on a brand-new database) | not deleted automatically |
| **Manual snapshot** `manual-<time>.db` | same folder | When you run the CLI `backup` command | not deleted automatically |
| **Pre-restore copy** `pre-restore-<time>.db` | same folder | Whenever you run `restore`, saving what was there | not deleted automatically |
| **Owner's download** | the owner's own cloud drive | Settings, Export data, **Download full backup** | until you delete it |

Only the `daily-` files are pruned. The others are small (a few megabytes at most); delete old ones by hand if the volume ever fills. A snapshot failure is logged as `{"level":"error","msg":"daily backup failed",...}`, never crashes the app, and is retried 30 minutes later.

### Be honest about what this protects

The nightly snapshots live **on the same volume as the database**. That gives two very different kinds of protection:

- **A mistake or a bad upgrade** (someone voided the wrong payments, a deploy went wrong): the nightly snapshots cover it. You lose at most the changes since the last snapshot, up to about a day.
- **The volume itself is lost** (provider failure, deleted by accident): the snapshots go with it. **Only the copy you downloaded survives**, and you lose everything entered since that download.

IQRA does not run a continuous off-site copy (Litestream or similar). That is a deliberate simplification for a centre this size. So **the off-site download is the real insurance**:

> The owner opens **Settings, Export data, Download full backup** (this calls `GET /api/export/backup.db`, owner only, and is written to the audit log) **at least once a month, and once a week for the first two months**, and saves the file in their own cloud drive (Google Drive, iCloud, OneDrive) in a private folder.

Put a repeating reminder in the owner's calendar now. If losing a month of entries would hurt, download weekly. Adding a continuous off-site replica later is possible and is the only way to close this gap fully, but it is more moving parts; do it only if the centre grows.

**What is inside the file:** the whole database. Every student, guardian phone number, family and staff login (passwords are stored hashed, not readable), fees, payments and receipts, attendance, exams and marks, notices, push subscriptions and the audit log. It is personal data about children. Keep it private, never email it or share a link to it, and delete drill copies when you are done.

### The restore drill (do this before launch, then every few months)

A backup you have never restored is a hope, not a backup. This runs entirely on your laptop, against a scratch copy, and touches nothing live. You need the repo and `pnpm install` done.

1. Download a backup from the live app (Settings, Export data, Download full backup). Say it landed in your Downloads folder as `iqra-backup-2026-12-14.db`.
2. In the repo folder, point the CLI at a **scratch** database and restore into it. Use full paths: the command runs inside `apps/server`, so a relative path would not find your file.

   Windows PowerShell:

   ```powershell
   $env:DATABASE_PATH = "$env:TEMP\iqra-drill\iqra.db"
   pnpm --filter @iqra/server cli restore "$env:USERPROFILE\Downloads\iqra-backup-2026-12-14.db"
   ```

   macOS or Linux:

   ```bash
   export DATABASE_PATH=/tmp/iqra-drill/iqra.db
   pnpm --filter @iqra/server cli restore ~/Downloads/iqra-backup-2026-12-14.db
   ```

   It prints a loud "stop the server first" warning (irrelevant for a scratch copy), checks the file, and writes the database.
3. Look at the result: `pnpm --filter @iqra/server cli list-users` should list your owner and staff. For a fuller check run `pnpm dev` in the same terminal (so it inherits `DATABASE_PATH`), open http://localhost:5173, sign in as the owner (with the password the owner had when the backup was taken), and confirm the students, the latest receipt and the fee dues are there.
4. Clean up: close `pnpm dev`, clear the variable (`Remove-Item Env:DATABASE_PATH` or `unset DATABASE_PATH`), and delete the scratch folder and, if you do not need it, the downloaded file.

`restore` refuses (and changes nothing) when the file is not a SQLite database, is damaged, is missing IQRA's tables, or was made by a newer version of IQRA than the code you are running.

### Restoring on the host

Use this for a real problem. **The IQRA server must be stopped while `restore` runs**: restoring under a running server loses data. The command never lets SQLite open or change the file you give it; it checks a copy, saves the current database as `pre-restore-<time>.db` in the backup folder, and then swaps the new one in. If the current database is too damaged to save, it stops and tells you to move it aside by hand.

The generic procedure is:

1. Decide which file: a `daily-*.db` already in `/data/backups` (no upload needed, best for "undo yesterday's mistake"), or the owner's downloaded file (needed if the volume was lost).
2. Stop the app, and get a shell on the host with the volume mounted.
3. If you are using a downloaded file, put it on the volume, for example as `/data/restore.db`.
4. From the folder the app runs in, with the same variables as the app (at least `DATABASE_PATH=/data/iqra.db` and `BACKUP_DIR=/data/backups`):

   ```
   node apps/server/dist/cli.js restore /data/backups/daily-2026-12-13.db
   ```

   (On a laptop use `pnpm --filter @iqra/server cli restore <file>` instead; the built `cli.js` exists on the host and needs no extra tools.)
5. Start the app again. If the backup is from an older version, the pending database upgrades run at boot (after a pre-migration snapshot). Sign in and check the data.
6. Delete `/data/restore.db` if you uploaded one.

On a VPS, step 2 is `systemctl stop iqra` and an SSH session, and step 3 is `scp`. That is all standard.

**On Railway, the platform-specific parts are the ones I could not verify, so read Railway's docs before you need them (and, ideally, rehearse once on a test project):**

- **(unverified)** How to stop the app so the volume is still reachable. A volume is only attached to a running service, so stopping the service entirely may leave you with nothing to open a shell in. One approach to check: temporarily change the service's start command to `sleep infinity` (so the container runs but IQRA does not), redeploy, then open a shell, do the restore, set the start command back to `pnpm start`, and redeploy.
- **(unverified)** How to open a shell inside the running service (Railway has a CLI for this; look up its current name and login steps in their docs) and how to get a file onto the volume. Railway has no simple upload button that I know of. A workable idea: put the backup in a private cloud-drive link, download it inside the shell with `node -e` and `fetch` (curl may not be installed), then **delete the link immediately**: the file is personal data.
- **(unverified)** Whether your service's variables are present in that shell. Check with `echo $DATABASE_PATH`, and set it by hand if it is empty.

If the shell route turns out to be too awkward, the fallback that needs no Railway knowledge is to run the drill on your laptop and confirm your data is recoverable, then escalate (Railway support, or move the app to a VPS where you have a normal shell).

You can also take a snapshot yourself before anything risky: in the host shell, `node apps/server/dist/cli.js backup` (safe while the server runs) writes `/data/backups/manual-<time>.db`, and `--out <file>` writes it where you say.

---

## 6. Upgrading

1. Make the change, run `pnpm typecheck && pnpm lint && pnpm test` locally.
2. `git push` to the branch Railway watches. Railway builds and deploys it. GitHub Actions (`.github/workflows/ci.yml`) also runs typecheck, lint, tests and the build on every push and pull request. By default Railway does not wait for those checks; if you want that, look for its "wait for CI" setting **(unverified)**.
3. At boot the server applies any new database migrations. When the database already exists and a migration is pending, it first writes `pre-migrate-<time>.db` into the backup folder, so a bad migration can be undone with `restore`.
4. Watch the deploy logs until you see `IQRA listening`, then open the site.

Rolling back the code (redeploying an older version) does not undo database changes. If an upgrade changed the database and you roll back, restore the `pre-migrate-*` snapshot too. Remember that `restore` refuses a database made by a newer version than the code that is running.

---

## 7. Monitoring

- **Is it up?** Make a free account at uptimerobot.com and add an HTTP(S) monitor for `https://<domain>/healthz` with email alerts. `/healthz` answers `{"ok":true}` after a trivial database query, so it also notices a broken database. The free plan checks about every 5 minutes.
- **What happened?** Use the platform's logs (Railway: the service's deployments, then the logs). The app writes one JSON line per request and a few notable events. Search for `"level":"error"` and especially `daily backup failed`.
- A quick monthly habit: after the owner downloads the backup, glance at the logs for errors.

---

## 8. Android and iPhone

### The easy way: install from the browser

On Android, open the site in Chrome, use the menu, and choose **Install app** (or *Add to Home screen*). Chrome builds a small signed app for it (a "WebAPK"), full screen, with its own icon, notifications, and automatic updates. There is no APK file, no keystore to guard, no "install from unknown sources" warning, and `ANDROID_PACKAGE` / `ANDROID_SHA256` are not needed. For most families this is the smoother path, and the app's install page walks them through it.

**iPhone:** open the site in Safari, tap Share, then **Add to Home Screen**. Notifications on iPhone only work for an app added to the Home Screen this way (iOS 16.4 or newer).

### A real APK (optional)

Build an APK only if you want a file families can receive on WhatsApp and tap. It is a thin wrapper that opens your website full-screen (a "Trusted Web Activity"). You need the live HTTPS site first.

1. **Build it**, either way:
   - **PWABuilder:** go to https://www.pwabuilder.com, enter your site's address, and choose the Android package. Pick a package ID (reverse-domain style, for example `in.yourcentre.iqra`), let it create a new signing key, and download the zip. It contains the APK, your signing keystore and a text file with the passwords and fingerprint. **(unverified: the exact contents of the zip, so read its instructions)**
   - **Bubblewrap CLI:** `npm install -g @bubblewrap/cli`, then `bubblewrap init --manifest https://<domain>/manifest.webmanifest` (it asks for the package ID and creates a signing key), then `bubblewrap build`. The signed `.apk` appears in the project folder.
2. **Keep the signing keystore and its passwords safe forever.** Android refuses to update an installed app when the new APK is signed with a different key, and the website vouches for the app by that key. Lose it and every installed copy has to be uninstalled and reinstalled. Store the keystore and passwords in your password manager and a private cloud-drive folder. **Never commit the keystore to the repo** (the repo's `.gitignore` excludes `*.keystore` and `*.jks`, but keep the file outside the repo folder anyway).
3. **Read the SHA-256 fingerprint of the signing key.** With the JDK's `keytool`: `keytool -list -v -keystore <your.keystore>` and copy the line that starts `SHA256:` (it looks like `AB:CD:...`). PWABuilder and Bubblewrap also show or write it. If you ever publish through Google Play with Play App Signing, Play Console shows a second fingerprint under *App integrity*; add that one too.
4. **Tell the server.** Set these variables and redeploy:

   ```
   ANDROID_PACKAGE=in.yourcentre.iqra
   ANDROID_SHA256=AB:CD:...:EF
   ```

   Several fingerprints go in one value, separated by commas. Check that `https://<domain>/.well-known/assetlinks.json` now shows your package and fingerprint. Until it does, the app opens with a browser address bar on top instead of full screen.
5. **Host the file.** Save the APK as `apps/web/public/downloads/iqra.apk`, commit, and push. The next deploy serves it at `https://<domain>/downloads/iqra.apk` as a download (never opened inline), and the app's install page already links to that address. Each new APK is a binary in git history, so do not rebuild it needlessly.
6. People install it by opening the link on their phone and allowing "install unknown apps" for their browser once. Warn them that Android may show a caution because the APK is not from the Play Store.

---

## 9. Pre-launch checklist

- [ ] Volume attached at `/data`, and a test student survived a redeploy.
- [ ] Restore drill done on a laptop with a real downloaded backup (section 5), and you know the Railway restore steps (or have decided to rehearse them).
- [ ] The owner changed the temporary password, and `INITIAL_OWNER_NAME` / `INITIAL_OWNER_PHONE` are removed from the variables.
- [ ] `NODE_ENV=production`, `TRUST_PROXY=true`, `PUBLIC_URL` set to the real address.
- [ ] VAPID keys set, with a real `VAPID_SUBJECT`, and a test notification received on a phone.
- [ ] A repeating calendar reminder for the owner: download the full backup weekly for two months, then monthly.
- [ ] UptimeRobot monitoring `/healthz`, alerts going to a real email.
- [ ] A test payment recorded and then voided, and the receipt looks right.
- [ ] Installed on a real Android phone (Chrome) and a real iPhone (Home Screen), and signed in as a family login.
- [ ] Each family has their login: the credentials sheet after creating a student has Copy and WhatsApp buttons (the password is shown once); write it on a paper slip if you prefer.
- [ ] Platform account protected with two-factor sign-in, and a second trusted person knows where the backups and the recovery steps are.

---

## 10. If something is wrong

- **The site says "IQRA API is running. The web app is not built here."** The build step did not run `pnpm build`, or ran only part of it. Check the build command in the platform settings and the build logs.
- **The deploy keeps restarting and the log starts with "Invalid environment configuration".** A variable has a bad value (for example `PUBLIC_URL` without `https://`). The log lists which one.
- **Sign-in "works" but you are signed out again immediately.** The login cookie is HTTPS-only in production. Open the site by its `https://` address, not plain `http://`.
- **Everyone's data disappeared after a deploy.** The database was not on the volume. Check that `DATABASE_PATH` is under the volume's mount path (`/data/iqra.db`) and that the volume is attached to the service. Then restore from a backup (section 5).
- **Sign-in says "Too many attempts. Try again in N minute(s)." for many people at once.** The login limit is 40 attempts per 10 minutes per visitor address. If `TRUST_PROXY` is not `true`, every visitor looks like the host's proxy, so they all share one allowance.
- **Linux build fails installing `better-sqlite3`.** It normally downloads a prebuilt binary for Linux x64 (glibc or musl) and Node 22, so no compiler is needed. If the host has no network access to GitHub releases, or an unusual CPU, it has to compile, which needs `python3`, `make` and a C++ compiler (`g++`).
