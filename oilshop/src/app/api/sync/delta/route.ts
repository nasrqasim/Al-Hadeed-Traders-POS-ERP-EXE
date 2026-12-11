import { NextRequest, NextResponse } from "next/server";
import { hasActiveAdminDb, hasActiveCloudConnection } from "@/lib/firestore/firestore";
import { adminDb } from "@/lib/firestore/admin";
import { getCollectionData } from "@/lib/firestore/fallbackStore";
import { isCloudBridgeConfigured, isFirestoreQuotaCooledDown, restGetCollection, restQueryUpdatedSince } from "@/lib/firestore/cloudRestBridge";
import { ERP_SYNC_COLLECTIONS, toIsoTimestamp } from "@/lib/syncMetadata";
import { buildCorsHeaders, corsOptionsResponse, verifySyncRequest } from "@/lib/syncServerHelper";

const gDeltaCache = globalThis as unknown as { __hubCloudPollByCol?: Map<string, number> };
if (!gDeltaCache.__hubCloudPollByCol) {
  gDeltaCache.__hubCloudPollByCol = new Map<string, number>();
}

function queryLocalHubSlice(colName: string, sinceIso: string): any[] {
  const all = getCollectionData(colName);
  if (!sinceIso) return all;
  const sinceMs = Date.parse(sinceIso);
  if (Number.isNaN(sinceMs)) return all;
  return all.filter((item) => {
    const ts = toIsoTimestamp(item?.updatedAt) || toIsoTimestamp(item?.createdAt) || toIsoTimestamp(item?.deletedAt);
    if (!ts) return false;
    return Date.parse(ts) > sinceMs;
  });
}

async function fetchCollectionDelta(colName: string, sinceIso: string): Promise<any[]> {
  const localDelta = queryLocalHubSlice(colName, sinceIso);
  const lastCloudMs = gDeltaCache.__hubCloudPollByCol!.get(colName) || 0;
  const hubCacheFresh = sinceIso && Date.now() - lastCloudMs < 15000;

  if (hasActiveCloudConnection() && !hubCacheFresh && !isFirestoreQuotaCooledDown()) {
    let remoteDocs: any[] | null = null;
    if (isCloudBridgeConfigured()) {
      try {
        remoteDocs = sinceIso
          ? await restQueryUpdatedSince(colName, sinceIso, 2000)
          : await restGetCollection(colName, 5000);
        gDeltaCache.__hubCloudPollByCol!.set(colName, Date.now());
      } catch {
        // Fall through to Admin SDK / local hub cache
      }
    }

    if (remoteDocs === null && hasActiveAdminDb() && adminDb) {
      try {
        const ref = sinceIso
          ? adminDb.collection(colName).where("updatedAt", ">", sinceIso).limit(2000)
          : adminDb.collection(colName).limit(5000);
        const snap = await Promise.race([
          ref.get(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Admin delta timeout")), 3000)),
        ]);
        remoteDocs = snap.docs.map((d: any) => ({ _id: d.id, id: d.id, ...d.data() }));
        gDeltaCache.__hubCloudPollByCol!.set(colName, Date.now());
      } catch {
        // Fall back cleanly to local hub cache
      }
    }

    if (Array.isArray(remoteDocs)) {
      if (localDelta.length === 0) return remoteDocs;
      const merged = new Map<string, any>();
      for (const r of remoteDocs) merged.set(String(r._id || r.id), r);
      for (const l of localDelta) {
        const lid = String(l._id || l.id);
        const existing = merged.get(lid);
        const lTs = Date.parse(toIsoTimestamp(l.updatedAt) || "1970-01-01T00:00:00.000Z");
        const eTs = existing ? Date.parse(toIsoTimestamp(existing.updatedAt) || "1970-01-01T00:00:00.000Z") : 0;
        if (!existing || lTs >= eTs) merged.set(lid, l);
      }
      return Array.from(merged.values());
    }
  }

  return localDelta;
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function GET(req: NextRequest) {
  const auth = await verifySyncRequest(req);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.reason || "Unauthorized" },
      { status: 403, headers: buildCorsHeaders(req) }
    );
  }

  try {
    const sinceParam = (req.nextUrl.searchParams.get("since") || "").trim();
    const colsParam = (req.nextUrl.searchParams.get("collections") || "").trim();
    const requestedCols = colsParam
      ? colsParam
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean)
      : [...ERP_SYNC_COLLECTIONS];

    const serverTime = new Date().toISOString();
    const changes: Record<string, any[]> = {};

    // Query in bounded concurrent batches of 8 to keep large-dataset memory & latency low
    const CONCURRENCY = 8;
    for (let i = 0; i < requestedCols.length; i += CONCURRENCY) {
      const slice = requestedCols.slice(i, i + CONCURRENCY);
      const results = await Promise.all(slice.map((col) => fetchCollectionDelta(col, sinceParam)));
      slice.forEach((col, idx) => {
        if (results[idx].length > 0) {
          changes[col] = results[idx];
        }
      });
    }

    const tombstones = await fetchCollectionDelta("sync_tombstones", sinceParam);

    return NextResponse.json(
      {
        ok: true,
        serverTime,
        since: sinceParam || null,
        businessId: auth.cfg.businessId,
        source: hasActiveCloudConnection() ? "firestore" : "local-hub",
        changes,
        tombstones,
      },
      { headers: buildCorsHeaders(req) }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Delta query failed" },
      { status: 500, headers: buildCorsHeaders(req) }
    );
  }
}

export const dynamic = "force-dynamic";
