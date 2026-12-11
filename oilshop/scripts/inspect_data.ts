import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, limit, query } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBzWSw27wDhUinMS-bMYfHCDqy60RdmXXs",
  authDomain: "al-hadeed-traders.firebaseapp.com",
  projectId: "al-hadeed-traders",
  storageBucket: "al-hadeed-traders.firebasestorage.app",
  messagingSenderId: "761871449563",
  appId: "1:761871449563:web:d892f5f502754aed463bfe"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

async function inspectData() {
  const collections = ["items", "parties", "invoices", "cashreceipts", "cashpayments"];
  for (const colName of collections) {
    try {
      const q = query(collection(db, colName), limit(3));
      const snap = await getDocs(q);
      console.log(`=== Collection: ${colName} (Count in sample: ${snap.docs.length}) ===`);
      snap.docs.forEach(doc => {
        const data = doc.data();
        console.log(`Doc [${doc.id}]:`, JSON.stringify(data).slice(0, 200));
      });
    } catch (err: any) {
      console.error(`Error fetching ${colName}:`, err?.message || err);
    }
  }
}

inspectData();
