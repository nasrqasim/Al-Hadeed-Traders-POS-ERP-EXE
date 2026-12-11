import { adminDb } from "../src/lib/firestore/admin";

async function verifyCounts() {
  const collectionsToTest = [
    "invoices",
    "parties",
    "items",
    "journalentries",
    "accounts",
    "cashreceipts",
    "bankpayments",
    "bankreceipts",
    "cashpayments",
    "employees",
    "categories"
  ];

  console.log("=== FIRESTORE DATA VERIFICATION ===");
  let totalDocs = 0;

  for (const colName of collectionsToTest) {
    try {
      const snap = await adminDb.collection(colName).get();
      console.log(`Collection: ${colName} -> Count: ${snap.docs.length}`);
      totalDocs += snap.docs.length;
      if (snap.docs.length > 0) {
        const sample = snap.docs[0];
        console.log(`   Sample doc ID: ${sample.id}`);
        console.log(`   Sample keys:`, Object.keys(sample.data()).slice(0, 10).join(", "));
      }
    } catch (err: any) {
      console.error(`Error querying collection ${colName}:`, err?.message || err);
    }
  }

  console.log(`=== TOTAL DOCS CHECKED: ${totalDocs} ===`);
}

verifyCounts();
