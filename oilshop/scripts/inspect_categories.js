const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// Load environment variables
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

async function check() {
  const snap = await getDocs(collection(db, 'categories'));
  console.log('Total categories in Firestore:', snap.size);
  const items = [];
  snap.forEach(doc => items.push({ id: doc.id, ...doc.data() }));
  
  const types = {};
  items.forEach(i => {
    const t = i.type || i.categoryType || 'NO_TYPE';
    types[t] = (types[t] || 0) + 1;
  });
  console.log('Types in Firestore:', types);

  console.log('\nAll Categories in Firestore:');
  items.forEach(i => {
    console.log(`- [${i.id}] "${i.name}" (type: ${i.type}, categoryType: ${i.categoryType}, parentId: ${i.parentId})`);
  });
}

check().catch(console.error);
