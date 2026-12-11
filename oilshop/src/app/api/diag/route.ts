import { adminDb } from "@/lib/firestore/admin";
import { getCollectionData } from "@/lib/firestore/fallbackStore";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    if (!adminDb || typeof (adminDb as any).listCollections !== "function") {
      const localCols = ["invoices", "items", "parties", "journalentries", "accounts", "banks", "users"];
      const collectionDetails: Record<string, number> = {};
      for (const col of localCols) {
        collectionDetails[col] = getCollectionData(col).length;
      }
      return NextResponse.json({
        firebaseProject: "al-hadeed-traders",
        firestoreConnection: "offline-local-mode",
        totalCollections: localCols.length,
        collections: collectionDetails
      });
    }

    const collections = await adminDb.listCollections();
    const collectionDetails: Record<string, number> = {};

    for (const col of collections) {
      const snap = await col.get();
      collectionDetails[col.id] = snap.docs.length;
    }

    return NextResponse.json({
      firebaseProject: "al-hadeed-traders",
      firestoreConnection: "success",
      totalCollections: collections.length,
      collections: collectionDetails
    });
  } catch (err: any) {
    return NextResponse.json({
      firebaseProject: "al-hadeed-traders",
      firestoreConnection: "error",
      error: err?.message || String(err)
    }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";
