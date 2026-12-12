import { NextRequest, NextResponse } from "next/server";
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc, normalizeCollectionName } from "@/lib/firestore/firestore";
import { recordTombstoneLocal } from "@/lib/firestore/fallbackStore";
import { clearDocumentCache } from "@/lib/firestore/genericRepository";
import {
  extractVoucherNumber,
  FINANCIAL_COLLECTIONS,
  resolveRecordConflict,
} from "@/lib/syncMetadata";
import { buildCorsHeaders, corsOptionsResponse, verifySyncRequest } from "@/lib/syncServerHelper";

interface PushOp {
  opId?: string;
  collection: string;
  docId: string;
  action: "upsert" | "delete";
  data?: Record<string, any>;
  baseUpdatedAt?: string | null;
}

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function POST(req: NextRequest) {
  const auth = await verifySyncRequest(req);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.reason || "Unauthorized" },
      { status: 403, headers: buildCorsHeaders(req) }
    );
  }

  try {
    const body = await req.json();
    const deviceId = String(body?.deviceId || req.headers.get("x-alhadid-device-id") || "remote-pc").trim();
    const ops: PushOp[] = Array.isArray(body?.operations) ? body.operations : [];
    const serverTime = new Date().toISOString();

    const results: Array<{
      opId: string | null;
      collection: string;
      docId: string;
      status: "applied" | "duplicate-ignored" | "conflict" | "failed";
      record?: any;
      reason?: string;
    }> = [];

    for (const rawOp of ops) {
      const colName = normalizeCollectionName(String(rawOp?.collection || "")).toLowerCase();
      const docId = String(rawOp?.docId || rawOp?.data?._id || rawOp?.data?.id || "").trim();
      const opId = rawOp?.opId ? String(rawOp.opId) : null;

      if (!colName || !docId) {
        results.push({
          opId,
          collection: colName,
          docId,
          status: "failed",
          reason: "missing-collection-or-docId",
        });
        continue;
      }

      try {
        clearDocumentCache(colName);

        if (rawOp.action === "delete") {
          const docRef = doc(collection("server", colName), docId);
          await deleteDoc(docRef);
          recordTombstoneLocal(colName, docId, deviceId, opId || undefined);
          results.push({ opId, collection: colName, docId, status: "applied" });
          continue;
        }

        const docRef = doc(collection("server", colName), docId);
        const existingSnap = await getDoc(docRef);
        const existingDoc = existingSnap.exists() ? { _id: docId, id: docId, ...existingSnap.data() } : null;

        // Protect immutable financial transactions from duplicate creation by voucherNo/opId
        if (!existingDoc && FINANCIAL_COLLECTIONS.has(colName)) {
          const allSnap = await getDocs(collection("server", colName));
          const allDocs = allSnap.docs.map((d: any) => ({ _id: d.id, id: d.id, ...d.data() }));
          const incomingVoucher = extractVoucherNumber(rawOp.data);
          const dup = allDocs.find((d: any) => {
            if (opId && d.opId && d.opId === opId) return true;
            if (incomingVoucher) {
              const existingVoucher = extractVoucherNumber(d);
              if (existingVoucher && existingVoucher === incomingVoucher && String(d._id || d.id) !== docId) {
                return true;
              }
            }
            return false;
          });
          if (dup) {
            results.push({
              opId,
              collection: colName,
              docId: String(dup._id || dup.id),
              status: "duplicate-ignored",
              record: dup,
              reason: dup.opId === opId ? "duplicate-opId" : `duplicate-voucher-${incomingVoucher}`,
            });
            continue;
          }
        }

        const opWriteTime = new Date().toISOString();
        const incomingPayload: Record<string, any> = {
          ...(rawOp.data || {}),
          _id: docId,
          id: docId,
          originDeviceId: rawOp.data?.originDeviceId || deviceId,
          updatedAt: opWriteTime,
          ...(opId ? { opId } : {}),
          ...(rawOp.baseUpdatedAt ? { _baseUpdatedAt: rawOp.baseUpdatedAt } : {}),
        };

        const resolved = resolveRecordConflict(existingDoc, incomingPayload, colName);
        if (resolved.action === "noop") {
          results.push({
            opId,
            collection: colName,
            docId,
            status: "duplicate-ignored",
            record: resolved.merged,
            reason: resolved.reason,
          });
          continue;
        }

        const toPersist: Record<string, any> = {
          ...resolved.merged,
          updatedAt: resolved.action === "conflict" ? resolved.merged.updatedAt : new Date().toISOString(),
        };
        delete toPersist._baseUpdatedAt;

        await setDoc(docRef, toPersist, { merge: true });
        results.push({
          opId,
          collection: colName,
          docId,
          status: resolved.action === "conflict" ? "conflict" : "applied",
          record: toPersist,
          ...(resolved.reason ? { reason: resolved.reason } : {}),
        });
      } catch (opErr: any) {
        results.push({
          opId,
          collection: colName,
          docId,
          status: "failed",
          reason: opErr?.message || "operation-error",
        });
      }
    }

    return NextResponse.json(
      {
        ok: true,
        serverTime: new Date().toISOString(),
        appliedCount: results.filter((r) => r.status === "applied" || r.status === "duplicate-ignored").length,
        failedCount: results.filter((r) => r.status === "failed").length,
        conflictCount: results.filter((r) => r.status === "conflict").length,
        results,
      },
      { headers: buildCorsHeaders(req) }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Sync push failed" },
      { status: 500, headers: buildCorsHeaders(req) }
    );
  }
}

export const dynamic = "force-dynamic";
