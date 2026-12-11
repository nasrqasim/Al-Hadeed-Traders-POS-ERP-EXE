import { NextRequest, NextResponse } from "next/server";
import { commitFallbackBatch, FallbackBatchOp } from "@/lib/firestore/fallbackStore";
import { clearDocumentCache } from "@/lib/firestore/genericRepository";
import { isLoopbackRequest } from "@/lib/syncServerHelper";

export async function POST(req: NextRequest) {
  // Strictly restricted to the local Desktop Electron server loopback origin
  if (!isLoopbackRequest(req)) {
    return NextResponse.json({ ok: false, error: "Forbidden: loopback only" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const ops: FallbackBatchOp[] = [];
    const touchedCollections = new Set<string>();

    const changes = body?.changes as Record<string, any[]> | undefined;
    if (changes && typeof changes === "object") {
      for (const [colName, docs] of Object.entries(changes)) {
        if (!Array.isArray(docs)) continue;
        touchedCollections.add(colName);
        for (const docItem of docs) {
          const docId = String(docItem?._id || docItem?.id || "").trim();
          if (!docId) continue;
          ops.push({ type: "setExact", colName, docId, data: docItem });
        }
      }
    }

    const tombstones = Array.isArray(body?.tombstones) ? body.tombstones : [];
    for (const tomb of tombstones) {
      const colName = String(tomb?.collection || "").trim();
      const docId = String(tomb?.docId || "").trim();
      if (!colName || !docId) continue;
      touchedCollections.add(colName);
      ops.push({ type: "delete", colName, docId, data: tomb });
    }

    if (ops.length > 0) {
      commitFallbackBatch(ops);
      touchedCollections.forEach((c) => clearDocumentCache(c));
    }

    return NextResponse.json({
      ok: true,
      appliedCount: ops.length,
      collections: Array.from(touchedCollections),
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "apply-remote failed" }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";
