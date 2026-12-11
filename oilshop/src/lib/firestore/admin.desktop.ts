/**
 * Desktop-safe Firebase Admin stub (ZERO embedded private keys or credentials).
 * Used exclusively during isolated desktop EXE builds (ALHADID_DESKTOP_BUILD=1).
 * Never bundles any service account private key inside the Electron binary.
 */
import * as admin from "firebase-admin";

let resolvedDb: admin.firestore.Firestore | null = null;

try {
  const externalKeyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (externalKeyPath && typeof window === "undefined") {
    const req = eval("require") as NodeRequire;
    const fs = req("fs") as typeof import("fs");
    if (fs.existsSync(externalKeyPath)) {
      const parsed = JSON.parse(fs.readFileSync(externalKeyPath, "utf8"));
      if (parsed?.project_id && parsed?.client_email && parsed?.private_key) {
        if (!admin.apps.length) {
          admin.initializeApp({
            credential: admin.credential.cert(parsed),
          });
        }
        resolvedDb = admin.firestore();
        resolvedDb.settings({ ignoreUndefinedProperties: true });
      }
    }
  }
} catch (err) {
  console.warn("[Desktop Admin] Operating without external Firebase Admin credentials (offline-first mode).", (err as Error)?.message || err);
  resolvedDb = null;
}

export const adminDb = resolvedDb as unknown as admin.firestore.Firestore;
