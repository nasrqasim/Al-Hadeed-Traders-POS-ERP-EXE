import { initializeApp } from "firebase/app";
import { getFirestore, doc, setDoc, deleteDoc } from "firebase/firestore";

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

async function testWrite() {
    console.log("Testing Firestore Web SDK write access to al-hadeed-traders...");
    const testRef = doc(db, "_systemlogs", "connection_test");
    await setDoc(testRef, { test: true, timestamp: new Date().toISOString() });
    console.log("✅ WRITE SUCCESSFUL! Firestore accepted the write.");
    await deleteDoc(testRef);
    console.log("✅ CLEANUP SUCCESSFUL!");
}

testWrite().catch(err => {
    console.error("❌ WRITE FAILED:", err.message);
    if (err.message.includes("PERMISSION_DENIED")) {
        console.error("\n👉 PERMISSION DENIED: Firebase Console rules are blocking client writes.");
        console.error("Please update rules in Firebase Console -> Firestore Database -> Rules:");
        console.error("  allow read, write: if request.time < timestamp.date(2026, 9, 15);");
    }
    process.exit(1);
});
