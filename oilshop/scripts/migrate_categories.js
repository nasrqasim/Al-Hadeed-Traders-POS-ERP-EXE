const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../.env.local') });

const { initializeApp } = require('firebase/app');
const { 
  getFirestore, 
  collection, 
  getDocs, 
  doc, 
  setDoc, 
  deleteDoc, 
  writeBatch 
} = require('firebase/firestore');

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const DEFAULT_CUSTOMER_CATEGORIES = [
  "Cash Customer",
  "Credit Customer",
  "Cash Customer (Jama)",
  "Credit Customer (Counter)",
  "Credit Customer Max",
  "Credit Customer (Haji Gul)",
  "Credit Customer (Makkah)",
  "Credit Customer (Radbook)"
];

const DEFAULT_VENDOR_CATEGORIES = [
  "General Supplier",
  "Oil Companies",
  "Spare Parts / Filters",
  "Local Distributors",
  "Import Suppliers",
  "Cash Vendor",
  "Credit Vendor"
];

async function migrateCategories() {
  console.log("Starting categories audit and migration...");

  const colRef = collection(db, "categories");
  const snap = await getDocs(colRef);
  console.log(`Found ${snap.size} total category documents in Firestore.`);

  const allDocs = [];
  snap.forEach(d => allDocs.push({ id: d.id, ...d.data() }));

  // Separate into Item, Customer, Vendor
  const itemDocs = [];
  const customerMap = new Map(); // name.toLowerCase() -> array of docs
  const vendorMap = new Map();   // name.toLowerCase() -> array of docs

  allDocs.forEach(d => {
    const isCust = d.categoryType === "CUSTOMER" || d.type === "customer";
    const isVend = d.categoryType === "VENDOR" || d.type === "vendor";
    const isItem = d.categoryType === "ITEM" || d.type === "main" || d.type === "sub" || (!isCust && !isVend);

    if (isCust) {
      const norm = (d.name || "").trim().toLowerCase();
      if (!customerMap.has(norm)) customerMap.set(norm, []);
      customerMap.get(norm).push(d);
    } else if (isVend) {
      const norm = (d.name || "").trim().toLowerCase();
      if (!vendorMap.has(norm)) vendorMap.set(norm, []);
      vendorMap.get(norm).push(d);
    } else {
      itemDocs.push(d);
    }
  });

  console.log(`- Item categories found: ${itemDocs.length}`);
  console.log(`- Distinct customer category names: ${customerMap.size}`);
  console.log(`- Distinct vendor category names: ${vendorMap.size}`);

  // 1. Update all Item Categories to have categoryType: "ITEM"
  console.log("\nUpdating Item categories with categoryType: 'ITEM'...");
  let itemsUpdated = 0;
  for (const item of itemDocs) {
    if (item.categoryType !== "ITEM") {
      const docRef = doc(db, "categories", item.id);
      await setDoc(docRef, {
        categoryType: "ITEM",
        type: item.type || "main",
        updatedAt: new Date().toISOString()
      }, { merge: true });
      itemsUpdated++;
    }
  }
  console.log(`Updated ${itemsUpdated} item categories.`);

  // 2. Canonicalize Customer Categories (keep 1 doc, delete duplicates)
  console.log("\nCanonicalizing Customer categories and deleting duplicates...");
  const customerCanonicalDocs = [];
  const customerDocsToDelete = [];

  // Ensure all DEFAULT_CUSTOMER_CATEGORIES are present
  const allCustomerNames = new Set([...DEFAULT_CUSTOMER_CATEGORIES]);
  for (const [_, docs] of customerMap.entries()) {
    if (docs[0]?.name) allCustomerNames.add(docs[0].name.trim());
  }

  for (const name of allCustomerNames) {
    const norm = name.toLowerCase();
    const existing = customerMap.get(norm) || [];
    
    if (existing.length === 0) {
      // Create new canonical
      const newId = doc(colRef).id;
      const canonicalData = {
        name,
        type: "customer",
        categoryType: "CUSTOMER",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await setDoc(doc(db, "categories", newId), canonicalData);
      customerCanonicalDocs.push({ id: newId, ...canonicalData });
      console.log(`Created missing canonical customer category: "${name}" (${newId})`);
    } else {
      // Keep the first document as canonical
      const canonical = existing[0];
      await setDoc(doc(db, "categories", canonical.id), {
        name: canonical.name || name,
        type: "customer",
        categoryType: "CUSTOMER",
        updatedAt: new Date().toISOString()
      }, { merge: true });
      customerCanonicalDocs.push(canonical);

      // Mark the rest for deletion
      for (let i = 1; i < existing.length; i++) {
        customerDocsToDelete.push(existing[i].id);
      }
    }
  }

  console.log(`Deleting ${customerDocsToDelete.length} duplicate customer category documents...`);
  for (const delId of customerDocsToDelete) {
    await deleteDoc(doc(db, "categories", delId));
  }
  console.log(`Deleted ${customerDocsToDelete.length} duplicates. Kept ${customerCanonicalDocs.length} unique customer categories.`);

  // 3. Canonicalize Vendor Categories (keep 1 doc, delete duplicates)
  console.log("\nCanonicalizing Vendor categories and deleting duplicates...");
  const vendorCanonicalDocs = [];
  const vendorDocsToDelete = [];

  const allVendorNames = new Set([...DEFAULT_VENDOR_CATEGORIES]);
  for (const [_, docs] of vendorMap.entries()) {
    if (docs[0]?.name) allVendorNames.add(docs[0].name.trim());
  }

  for (const name of allVendorNames) {
    const norm = name.toLowerCase();
    const existing = vendorMap.get(norm) || [];

    if (existing.length === 0) {
      // Create new canonical
      const newId = doc(colRef).id;
      const canonicalData = {
        name,
        type: "vendor",
        categoryType: "VENDOR",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await setDoc(doc(db, "categories", newId), canonicalData);
      vendorCanonicalDocs.push({ id: newId, ...canonicalData });
      console.log(`Created missing canonical vendor category: "${name}" (${newId})`);
    } else {
      const canonical = existing[0];
      await setDoc(doc(db, "categories", canonical.id), {
        name: canonical.name || name,
        type: "vendor",
        categoryType: "VENDOR",
        updatedAt: new Date().toISOString()
      }, { merge: true });
      vendorCanonicalDocs.push(canonical);

      for (let i = 1; i < existing.length; i++) {
        vendorDocsToDelete.push(existing[i].id);
      }
    }
  }

  console.log(`Deleting ${vendorDocsToDelete.length} duplicate vendor category documents...`);
  for (const delId of vendorDocsToDelete) {
    await deleteDoc(doc(db, "categories", delId));
  }
  console.log(`Deleted ${vendorDocsToDelete.length} duplicates. Kept ${vendorCanonicalDocs.length} unique vendor categories.`);

  // Final count verification
  const finalSnap = await getDocs(colRef);
  console.log(`\nMigration complete! Total categories now in Firestore: ${finalSnap.size}`);
  const finalSummary = { ITEM: 0, CUSTOMER: 0, VENDOR: 0 };
  finalSnap.forEach(d => {
    const data = d.data();
    finalSummary[data.categoryType] = (finalSummary[data.categoryType] || 0) + 1;
  });
  console.log("Final breakdown in Firestore:", finalSummary);
}

migrateCategories().catch(console.error);
