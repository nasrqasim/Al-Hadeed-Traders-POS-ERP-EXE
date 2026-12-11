# Al Hadeed Traders ERP — Client Deployment, Sync & Auto-Update Guide

This guide explains how to deploy, configure, synchronize, update, and recover **Al Hadeed Traders ERP** across multiple Windows client PCs (`PC 1`, `PC 2`, etc.) without distributing private Firebase Admin credentials inside client installers.

---

## 1. Security Architecture (Strict Credential Rule)

- **NEVER copy or bundle `al-hadeed-traders-firebase-adminsdk-*.json`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL`, or `GOOGLE_APPLICATION_CREDENTIALS` into client PC installers.**
- In packaged desktop mode (`desktop/main.js`), the Electron main process explicitly strips `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL`, `MONGODB_URI`, `WHATSAPP_ACCESS_TOKEN`, and `GOOGLE_APPLICATION_CREDENTIALS` before starting the local Next.js runtime.
- Client EXEs support **two** multi-PC synchronization modes:
  1. **Direct Firebase Cloud Sync (Recommended — Zero Server / Zero Vercel Needed):** Uses Firebase Client SDK (`firebase/auth` + `firebase/firestore`) authenticated by each operator's Firebase Email/Password account, protected strictly by server-enforced `firestore.rules` + `business_members/{uid}`.
  2. **Optional Cloud Sync Hub:** If you prefer a dedicated LAN/cloud Hub server, clients authenticate to the Hub using `businessId` + `syncSecretToken` (`X-Alhadid-Sync-Secret`) + unique `deviceId`. Unauthorized requests receive **HTTP `403 Forbidden`**.

---

## 2. Option A (Recommended): Direct Firebase Cloud Sync — One-Time Firebase Setup (No Vercel / No Custom Server)

You do **not** need Vercel, Railway, Render, or any standalone Node server when using Direct Firebase Cloud Sync. Every client EXE connects directly to Google Cloud Firestore while continuing to read and write strictly from its own local offline database (`Dexie` + `local-db`).

Perform these **one-time** setup steps in the Firebase Console (`al-hadeed-traders` project):

1. **Enable Firebase Authentication (Email/Password):**
   - Open Firebase Console -> **Authentication** -> **Sign-in method** -> Enable **Email/Password**.
   - Under **Users**, create an account for each authorized PC/operator (copy each user's **UID**).
2. **Deploy Updated Firestore Security Rules & Composite Indexes:**
   - From `d:\Alhadid traders\oilshop`:
     ```powershell
     npx firebase-tools login
     npx firebase-tools deploy --only firestore:rules,firestore:indexes
     ```
   - `oilshop/firestore.rules` enforces:
     - Authenticated Firebase users only (`request.auth != null`)
     - Active membership in `business_members/{uid}` (`allow list, create, update, delete: if false` prevents any user from tampering with their own `businessId` or `role`)
     - Strict `businessId` tenant isolation on every read/create/update/delete
     - Role-based delete protection (`superadmin`/`admin` only for financial deletions; `synctombstones` immutable)
   - `oilshop/firestore.indexes.json` includes composite `(businessId ASC, updatedAt ASC)` indexes for paginated incremental sync across all 38 ERP collections + `synctombstones`.
3. **Register Authorized Users in `business_members/{uid}`:**
   - In Firestore Database, create collection `business_members` and add a document whose Document ID equals the user's Auth `uid`:
     ```json
     {
       "businessId": "al-hadeed-traders-main",
       "role": "superadmin",
       "active": true,
       "email": "owner@alhadeedtraders.com"
     }
     ```
   - Supported roles in rules: `superadmin`, `admin`, `manager`, `accountant`, `cashier`, `salesman`, `sales_user`, `user`.
4. **Ensure Firestore Plan Supports Production Traffic:**
   - Upgrade `al-hadeed-traders` from the free Spark tier to **Blaze** if daily sync traffic hits `429 RESOURCE_EXHAUSTED`.
5. **Backfill `businessId` on Any Legacy Cloud Docs (If Migrating Pre-Existing Firestore Docs):**
   - If you previously uploaded backup records directly to root collections without a `businessId` field, stamp `"businessId": "al-hadeed-traders-main"` onto those Firestore docs once using your owner/Admin script so client `where("businessId", "==", ...)` paginated queries match them cleanly.

### Connecting Client PCs to Direct Firebase Sync
1. Open **Al Hadeed Traders ERP** -> log in -> open **Settings -> Sync Status** (`/settings/sync-status`).
2. Confirm **Business ID** is `al-hadeed-traders-main`.
3. Under **Direct Firebase Cloud Sync (Deployment-Free)**, enter your authorized Firebase **Email** & **Password** and click **Sign In & Enable Direct Firebase Sync**.
4. Navbar status transitions honestly from **Local Only** -> **Connecting to Firebase** -> **Connected to Firebase** / **All Changes Synced**.
5. Any time you want to pull another PC's updates immediately, click **Refresh** (in the navbar or on Customers/Vendors/Items/Reports pages) — it checks Firebase, downloads changes & tombstones into this PC's local DB, and updates the UI without reloading the application.

---

## 2B. Option B (Optional): Central Cloud Sync Hub Setup (Server / Owner Host)

Only use this section if you explicitly want to route sync through an optional custom Hub server:

1. Connect your Vercel project (`oilshop`) to GitHub repository `https://github.com/nasrqasim/Najeeb-OilShop-Firebase-` (`main` branch).
2. Configure the Hub server's environment variables:
   - `NODE_ENV=production`
   - `ALHADID_DESKTOP_MODE=0`
   - `ALHADID_OFFLINE_ONLY=0`
   - `ALHADID_BUSINESS_ID=al-hadeed-traders-main` (or your chosen company/tenant ID)
   - `ALHADID_SYNC_SECRET=<strong-random-shared-secret>`
   - `NEXTAUTH_SECRET=<at-least-32-character-random-secret>`
   - `NEXTAUTH_URL=https://your-hub-domain.example`
   - Firebase Admin credentials on the Hub **only** (`FIREBASE_SERVICE_ACCOUNT_PATH` or `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`).
3. Verify Hub health by visiting:
   ```text
   https://your-hub-domain.example/api/sync/config
   ```
   Confirm the JSON response includes `"ok": true`, `"mode": "cloud-hub"`, and `"hasCloudBridge": true`.

---

## 3. Installing the Software on Client PCs

1. Distribute the NSIS installer from `desktop/release/public-updates/Al-Hadeed-Traders-Setup.exe` (or via your hosted GitHub Release / HTTPS release feed).
   - **Verified Build v1.0.0 File Size:** `99,122,527` bytes (`94.53 MB`)
   - **Verified SHA-256:** `c247af31669fc18e4a8b43b1fc7223d09e73e3590bb71a626a96b14f6c2392d1`
   - **Authenticode Status:** `NotSigned` (self/unsigned build unless you supply a Windows code-signing certificate at build time)
2. Run `Al-Hadeed-Traders-Setup.exe` on `PC 1`, `PC 2`, etc. (per-user install, creates Desktop and Start Menu shortcuts for **Al Hadeed Traders ERP**).
3. Launch **Al Hadeed Traders ERP** from the shortcut. Wait for local Next.js startup and log in on the login screen.
   - No Chrome, Edge, browser window, or internet connection is required merely to launch or use the installed EXE offline.

### Persistent Client AppData Directory (`userData`)

All client business state lives under Electron's `app.getPath("userData")` directory (for this package `"name": "al-hadeed-traders-desktop"`, `%APPDATA%\al-hadeed-traders-desktop\` on Windows), completely separate from the program binaries:

- `local-db/*.json` — Server-side offline JSON collection store and `_sync_outbox.json` / tombstones
- `sync-config.json` — Cloud Sync Hub URL, `businessId`, `deviceId`, and `syncSecretToken`
- `device-id.txt` — Stable unique identifier for that PC
- `update-config.json` — Optional custom HTTPS update feed override (`{ "feedUrl": "https://..." }`)
- `updater-status.json` — Current updater state, SHA-256 verification status, and download errors
- `db-backups/pre-update-*` — Automatic pre-update snapshots created before installing updates
- Chromium `IndexedDB` (`oilshopERP`) — Browser-layer Dexie offline database & pending `syncQueue`

---

## 4. Connecting `PC 1` and `PC 2` to the Cloud Sync Hub

Do **not** skip this step: if `cloudSyncUrl` is empty, the navbar badge shows `Local Only — Configure Hub` and changes remain local to that PC only.

### Method A — Configure Inside the Application UI (Recommended)

1. Open **Al Hadeed Traders ERP** and log in.
2. Open **Settings → Sync Status** (`/settings/sync-status`) (or click the navbar sync badge).
3. Enter the exact same tenant details on both `PC 1` and `PC 2`:
   - **Cloud Sync Hub URL:** `https://your-hub-domain.example` (no trailing slash)
   - **Business ID:** `al-hadeed-traders-main` (exact match to Hub `ALHADID_BUSINESS_ID`)
   - **Sync Secret:** `<exact ALHADID_SYNC_SECRET from Hub>`
4. Click **Save**. The client writes `sync-config.json` cleanly, starts `/api/sync/events` SSE listeners, and performs an immediate bidirectional sync.

### Method B — Pre-Provisioning via `sync-config.json` or Environment Variables

You may pre-place `%APPDATA%\Al Hadeed Traders\sync-config.json` before launch:

```json
{
  "cloudSyncUrl": "https://your-hub-domain.example",
  "businessId": "al-hadeed-traders-main",
  "syncSecretToken": "YOUR_HUB_SYNC_SECRET",
  "autoSyncEnabled": true
}
```

Or launch with environment variables:
`ALHADID_CLOUD_SYNC_URL`, `ALHADID_BUSINESS_ID`, `ALHADID_SYNC_SECRET`.

---

## 5. First-Time Initialization, Offline Usage & Real-Time Multi-PC Sync

### First-Time Initialization
- On first startup on a new PC, `ensureOfflineDataSeeded()` hydrates local IndexedDB (`oilshopERP`) from the bundled baseline dataset (`GLOBAL_BACKUP_MAX_TS = 2026-12-07T14:44:31.077Z`) and sets `INITIAL_SEED_CURSOR = "2026-12-07T14:45:00.000Z"` before starting incremental cloud delta pulls (`startAutoSync()`).
- Because offline hydration runs before remote incremental pulls, new PCs do not needlessly re-download the entire historical database on boot and startup never blocks waiting for internet.

### Normal Online Two-Way Sync
- Writes on `PC 1` (e.g., creating a customer, sale, purchase, voucher, payment, receipt, journal entry, or expense) save locally, push idempotently (`opId`) to the Hub (`/api/sync/push`), write to Firestore, and broadcast over SSE (`/api/sync/events`).
- Connected PCs (`PC 2`) receive incremental deltas via `/api/sync/delta`, apply changes into Dexie IndexedDB and `local-db`, and dispatch `erp-remote-data-updated` so open ERP screens update live without reload or restart.
- Deletions record entries in `sync_tombstones` so offline devices do not resurrect deleted records when they reconnect.

### Offline Work & Automatic Reconnect
- When internet disconnects, the navbar badge shows `Offline — Changes Saved Locally` (plus pending count as records are saved).
- Offline creates/updates/deletes persist safely across EXE closes and restarts in IndexedDB `syncQueue` and `local-db/_sync_outbox.json`.
- When connectivity returns, `syncPendingQueue()` flushes queued operations FIFO, downloads missed remote changes, and transitions the navbar indicator back to `Online — Synced`.
- You can inspect pending/failed items or trigger a manual check anytime from `/settings/sync-status` or the navbar sync refresh button.

---

## 6. Centralized Software Auto-Updates

### Default & Custom Hosting Feeds

By default (`desktop/package.json`), the desktop app checks **GitHub Releases**:
- Repository: `github:nasrqasim/Al-Hadeed-Traders-POS-ERP-EXE`

If you host updates on Firebase Hosting, Cloudflare Pages, S3, or your own HTTPS server instead of GitHub Releases, place `update-config.json` in `userData`:

```json
{
  "feedUrl": "https://updates.your-domain.example/releases"
}
```

Your feed base URL must publicly serve all four generated artifacts from `desktop/release/public-updates/`:
1. `release-manifest.json`
2. `latest.yml`
3. `Al-Hadeed-Traders-Setup.exe`
4. `Al-Hadeed-Traders-Setup.exe.blockmap`

### How to Publish a New Version

From `d:\Alhadid traders\desktop`:

1. **Build and stage artifacts** (example bumping to `1.0.1` for GitHub Releases):
   ```powershell
   npm run release:manifest -- --version 1.0.1 --write-version --build --short-notes "Bug fixes & sync improvements" --notes "Full release description"
   ```
   Or for a custom HTTPS update server:
   ```powershell
   npm run release:manifest -- --version 1.0.1 --write-version --build --base-url "https://updates.your-domain.example/releases/v1.0.1"
   ```
2. **Upload artifacts cleanly**:
   - Upload all 4 files in `desktop/release/public-updates/` to the GitHub Release tag (e.g., `v1.0.1`) at `https://github.com/nasrqasim/Al-Hadeed-Traders-POS-ERP-EXE/releases` — or run `npm run release:publish -- --version 1.0.1 --write-version` after authenticating GitHub CLI (`gh auth login`).
3. **Client Detection & Safe Installation**:
   - Running EXEs check for updates automatically at startup (`~12s`), every `4` hours, upon network reconnection, and via manual check.
   - When a newer semantic version exists, the navbar displays **Update Available** (`UpdateNotification`), showing Current Version, Latest Version, Release Date, Short Release Notes, **Update Now**, and **Remind Me Later**.
   - Clicking **Update Now** downloads the installer, verifies SHA-256 checksum + PE header (`MZ`) + Authenticode metadata, backs up `userData` (`local-db`, `sync-config.json`, `device-id.txt`, `update-config.json`) into `db-backups/pre-update-*`, writes `pending-update-verification.json`, and installs safely without deleting business data.

---

## 7. Backup, Recovery & Troubleshooting

### Manual Data Backup & Restore
- **Full PC Backup:** Close the ERP EXE cleanly and copy the entire `%APPDATA%\Al Hadeed Traders\` folder (`local-db/`, `sync-config.json`, `device-id.txt`, `db-backups/`) to an external drive.
- **Post-Update Rollback/Restore:** Close the EXE, copy the `local-db/` folder and config files from the most recent `%APPDATA%\Al Hadeed Traders\db-backups\pre-update-*` snapshot back into `%APPDATA%\Al Hadeed Traders\`, and relaunch the ERP.

### Troubleshooting Quick Reference

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| Navbar shows `Local Only` or `Authentication Required` | Neither Direct Firebase Sign-In nor Hub URL is configured/signed in | Open **Settings → Sync Status** (`/settings/sync-status`) and sign in under **Direct Firebase Cloud Sync** (or optionally configure a Hub URL). |
| Navbar shows `Firebase Not Configured` | Email/Password provider disabled on Firebase project (`CONFIGURATION_NOT_FOUND`) | In Firebase Console (`al-hadeed-traders`), open **Authentication -> Sign-in method** and enable **Email/Password**. |
| Sync shows `Permission Denied` | Missing or mismatched `business_members/{uid}` or deployed rules | Deploy `oilshop/firestore.rules` + `firestore.indexes.json` and ensure `business_members/{uid}` has `"active": true`, valid `"role"`, and matching `"businessId"`. |
| Navbar shows `Conflict Detected (N)` | Two PCs edited the same financial/master record offline | Open **Settings → Sync Status** (`/settings/sync-status`), review conflicting fields under **Detected Sync Conflicts**, and pick **Keep Cloud** or **Keep Local (Push)**. |
| Sync fails with `403 Unauthorized` | Mismatched `businessId` or wrong `syncSecretToken` | Verify `businessId` and `syncSecretToken` on the client exactly match `ALHADID_BUSINESS_ID` and `ALHADID_SYNC_SECRET` on the Cloud Sync Hub. |
| Client stays `Offline — Changes Saved Locally` while internet works | Network outage during previous check or Hub unreachable | Confirm `https://<hub-url>/api/sync/config` loads from that PC; click the manual refresh icon in the navbar or open `/settings/sync-status` and click Sync Now. |
| PC 1 updates do not appear on PC 2 | One PC points to a different Hub or `Local Only` | Compare `cloudSyncUrl` and `businessId` on both PCs inside `/settings/sync-status` and confirm both show `Online — Synced`. |
| Update check reports 404 or fails download | Release tag `vX.Y.Z` does not yet exist or lacks one of the 4 feed files | Verify `release-manifest.json`, `latest.yml`, `Al-Hadeed-Traders-Setup.exe`, and `Al-Hadeed-Traders-Setup.exe.blockmap` are all publicly accessible at your feed URL with matching SHA-256 hashes. |
| Corrupted or interrupted update download | Network drop mid-download or hash mismatch | Click **Update Now** again after internet stabilizes; partial downloads fail verification safely without replacing the installed version or clearing `local-db`. |
| Hub returns or logs `429 RESOURCE_EXHAUSTED` | Firebase Spark free-tier daily read/write quota reached | Wait for Firebase daily quota reset or upgrade the Firebase project (`al-hadeed-traders`) to the Blaze plan so Firestore reads/writes never throttle during production traffic. |
