import * as admin from 'firebase-admin';

let resolvedDb: admin.firestore.Firestore | null = null;

try {
  if (typeof window === 'undefined' && process.env.ALHADID_OFFLINE_ONLY !== '1') {
    const saPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
    if (saPath) {
      const req = eval('require') as NodeRequire;
      const fs = req('fs') as typeof import('fs');
      if (fs.existsSync(saPath)) {
        const parsed = JSON.parse(fs.readFileSync(saPath, 'utf8'));
        if (parsed?.project_id && parsed?.client_email && parsed?.private_key) {
          if (!admin.apps.length) {
            admin.initializeApp({ credential: admin.credential.cert(parsed) });
          }
          resolvedDb = admin.firestore();
          resolvedDb.settings({ ignoreUndefinedProperties: true });
        }
      }
    } else if (process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
      const privateKey = process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n');
      const serviceAccount: admin.ServiceAccount = {
        projectId: process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'al-hadeed-traders',
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey,
      };
      if (!admin.apps.length) {
        admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
      }
      resolvedDb = admin.firestore();
      resolvedDb.settings({ ignoreUndefinedProperties: true });
    }
  }
} catch (err) {
  console.warn('[Firestore Admin] Falling back cleanly without Admin SDK credentials:', (err as Error)?.message || err);
  resolvedDb = null;
}

export const adminDb = resolvedDb as unknown as admin.firestore.Firestore;
