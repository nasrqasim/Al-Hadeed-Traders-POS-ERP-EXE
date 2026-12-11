import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs } from "firebase/firestore";
import bcrypt from "bcryptjs";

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

async function inspectUsers() {
  console.log("=== USERS COLLECTION INSPECTION ===");
  try {
    const snap = await getDocs(collection(db, "users"));
    console.log(`Total users found: ${snap.docs.length}`);
    for (const doc of snap.docs) {
      const data = doc.data();
      console.log(`User ID: ${doc.id}`);
      console.log(`   username: ${data.username}`);
      console.log(`   email: ${data.email}`);
      console.log(`   name: ${data.name}`);
      console.log(`   role: ${data.role}`);
      console.log(`   isActive: ${data.isActive}`);
      console.log(`   password hash exists: ${Boolean(data.password)} (length: ${data.password?.length})`);
      if (data.password) {
        const testPass = "Najeeb@ErpAdmin";
        const matches = await bcrypt.compare(testPass, data.password);
        console.log(`   Password '${testPass}' matches hash: ${matches}`);
      }
    }
  } catch (err: any) {
    console.error("Error inspecting users:", err?.message || err);
  }
}

inspectUsers();
