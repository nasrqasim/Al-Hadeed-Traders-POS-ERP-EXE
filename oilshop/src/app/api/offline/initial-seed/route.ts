import { NextResponse } from "next/server";
import { getCollectionData } from "@/lib/firestore/fallbackStore";
import { ERP_SYNC_COLLECTIONS, SYNC_BACKUP_VERSION } from "@/lib/syncMetadata";

export async function GET() {
  try {
    const data: Record<string, any[]> = {};
    for (const col of ERP_SYNC_COLLECTIONS) {
      data[col] = getCollectionData(col);
    }

    return NextResponse.json({
      ok: true,
      version: SYNC_BACKUP_VERSION,
      totalCollections: ERP_SYNC_COLLECTIONS.length,
      data,
    });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";
