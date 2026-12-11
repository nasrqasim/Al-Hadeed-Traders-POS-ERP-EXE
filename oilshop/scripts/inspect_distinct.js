const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../.env.local') });

const { initializeApp } = require('firebase/app');
const { getFirestore, collection, getDocs } = require('firebase/firestore');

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

async function inspect() {
  const snap = await getDocs(collection(db, 'categories'));
  const cats = [];
  snap.forEach(d => cats.push({ id: d.id, ...d.data() }));

  const custCats = new Map();
  const vendCats = new Map();
  const itemCats = [];

  cats.forEach(c => {
    const isCust = c.categoryType === 'CUSTOMER' || c.type === 'customer';
    const isVend = c.categoryType === 'VENDOR' || c.type === 'vendor';

    if (isCust) {
      if (!custCats.has(c.name)) custCats.set(c.name, []);
      custCats.get(c.name).push(c.id);
    } else if (isVend) {
      if (!vendCats.has(c.name)) vendCats.set(c.name, []);
      vendCats.get(c.name).push(c.id);
    } else {
      itemCats.push(c);
    }
  });

  console.log('Customer categories (distinct names and count of duplicates):');
  for (const [name, ids] of custCats.entries()) {
    console.log(`  - "${name}": ${ids.length} docs (sample id: ${ids[0]})`);
  }

  console.log('\nVendor categories (distinct names and count of duplicates):');
  for (const [name, ids] of vendCats.entries()) {
    console.log(`  - "${name}": ${ids.length} docs (sample id: ${ids[0]})`);
  }

  console.log('\nItem categories count:', itemCats.length);
}
inspect().catch(console.error);
