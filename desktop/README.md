# Al Hadeed Traders ERP — Windows Desktop Application

## Deliverable Locations
- **Windows Installer**: `Al-Hadeed-Traders-Setup.exe` (`desktop/release/Al-Hadeed-Traders-Setup.exe`)
- **Unpacked Portable Executable**: `Al Hadeed Traders.exe` (`desktop/release/win-unpacked/Al Hadeed Traders.exe`)

## Architecture & Security Summary
- **Runtime**: Electron (`v33`) launching the isolated Next.js standalone server on `127.0.0.1` (no Chrome, Edge, or Vercel server needed to open or use the app).
- **Local Persistence (`AppData`)**:
  - Client offline storage: Chromium IndexedDB (**Dexie `oilshopERP`**) persisted inside `%APPDATA%\Al Hadeed Traders\`.
  - Server offline database: Atomic JSON persistence (`write` -> `.tmp` + `.bak` -> rename) inside `%APPDATA%\Al Hadeed Traders\local-db\`.
  - Initial launch seeds `%APPDATA%\Al Hadeed Traders\local-db\` once from the verified backup dataset (`2,397` invoices, `310` items, `123` parties, `6,814` journal entries, accounts, banks, users, settings).
  - Subsequent launches and installer upgrades **preserve existing local data** and never overwrite `%APPDATA%\Al Hadeed Traders\`.
- **Zero Exposed Secrets**:
  - `desktop/scripts/prepare-desktop.mjs` swaps `@/lib/firestore/admin` with `src/lib/firestore/admin.desktop.ts` during desktop builds (`ALHADID_DESKTOP_BUILD=1`), excludes all `.env*` files, generates a unique per-machine `NEXTAUTH_SECRET` in `%APPDATA%\Al Hadeed Traders\runtime-secret.key`, and scans the compiled bundle to verify zero Firebase Admin private keys or cloud tokens exist inside the EXE.

## Windows Installation Instructions
1. Double-click `desktop\release\Al-Hadeed-Traders-Setup.exe`.
2. Choose an installation folder (defaults to `LocalAppData\Programs\Al Hadeed Traders`) and finish the setup wizard.
3. Open **Al Hadeed Traders ERP** from your Desktop or Start Menu shortcut — works completely offline immediately.
4. Sign in using your existing ERP credentials (for example `superadmin`, `admin`, or `user1najeeboilshop@gmail.com`).

## Enabling Optional Live Firebase Sync Later
By default (`ALHADID_OFFLINE_ONLY=1`), zero Firebase Admin private keys are packaged inside the EXE and the app runs 100% offline-first locally.
When you are ready to reconnect cloud sync on a trusted shop machine (or once your remote Vercel/Firebase Auth endpoint is active):
- Either place an external Firebase service account JSON file at `%APPDATA%\Al Hadeed Traders\firebase-service-account.json` on that private shop PC (outside the EXE) and restart the app, **OR** unpause Vercel / configure Firebase Client Authentication.

## Automatic Software Updates (`electron-updater`)
- **Default Release Provider**: GitHub Releases on `nasrqasim/Al-Hadeed-Traders-POS-ERP-EXE` (packaged inside `resources/app-update.yml`).
- **Behavior**:
  - Checks silently in the background 12 seconds after startup (or manually via **Al Hadeed ERP -> Check for Software Updates...**).
  - If offline or no update server is reachable, update errors are ignored cleanly without blocking offline ERP usage.
  - Downloads updates automatically (`autoDownload: true`), prevents duplicate re-downloads of the same version, prompts before restarting (`Restart and Install Now` vs `Install Later on Exit`), and installs cleanly on exit while **100% preserving** `%APPDATA%\Al Hadeed Traders\local-db\` and IndexedDB.
- **Custom Update Server Override (Optional)**:
  - Set environment variable `ALHADID_UPDATE_FEED_URL=https://updates.example.com/alhadeed/`, **OR**
  - Create `%APPDATA%\Al Hadeed Traders\update-config.json` with:
    ```json
    { "feedUrl": "https://updates.example.com/alhadeed/" }
    ```
- **Publishing a New Release**:
  1. Bump `"version"` in `desktop/package.json` (for example `"1.0.1"`).
  2. Run `cd "d:\Alhadid traders\desktop"` and `npm run build:exe` (with Windows Authenticode signing certificate configured via `CSC_LINK` / `CSC_KEY_PASSWORD` for production rollouts).
  3. Upload `Al-Hadeed-Traders-Setup.exe`, `Al-Hadeed-Traders-Setup.exe.blockmap`, and `latest.yml` from `desktop/release/` to your GitHub Release or generic HTTPS update server.

## Rebuilding the Desktop Installer
```powershell
cd "d:\Alhadid traders\desktop"
npm install
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm run build:exe
```
The standard Vercel web build in `oilshop/` remains completely isolated (`npm run build` without `ALHADID_DESKTOP_BUILD=1`).
