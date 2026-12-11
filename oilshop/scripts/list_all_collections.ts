import { adminDb } from "../src/lib/firestore/admin";

async function listCollections() {
  try {
    const collections = await adminDb.listCollections();
    console.log(`=== FIRESTORE COLLECTIONS COUNT: ${collections.length} ===`);
    for (const col of collections) {
      const snap = await col.limit(1).get();
      console.log(`Collection: "${col.id}" -> Sample doc count check: ${snap.docs.length > 0 ? "has docs" : "empty"}`);
    }
  } catch (err: any) {
    console.error("Error listing collections:", err?.message || err);
  }
}

listCollections();
