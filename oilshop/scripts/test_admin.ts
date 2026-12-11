import { adminDb } from "../src/lib/firestore/admin";

async function test() {
  try {
    console.log("Fetching items via adminDb...");
    const snap = await adminDb.collection("items").limit(5).get();
    console.log("Success! Items fetched count:", snap.docs.length);
    snap.docs.forEach(doc => console.log("Item ID:", doc.id, doc.data().name || doc.data().code));
  } catch (err: any) {
    console.error("AdminDb Error:", err?.message || err);
  }
}

test();
