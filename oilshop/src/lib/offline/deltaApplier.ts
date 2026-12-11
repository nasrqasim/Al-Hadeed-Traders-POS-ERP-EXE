import { offlineDB, upsertRecordsByMongoId } from "@/lib/dexie";
import { toIsoTimestamp } from "@/lib/syncMetadata";

export function broadcastRemoteDataUpdated(detail?: {
  collections?: string[];
  updatedCount?: number;
  deletedCount?: number;
  source?: string;
}): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("erp-remote-data-updated", { detail }));
  window.dispatchEvent(new CustomEvent("dashboard-refresh"));
  window.dispatchEvent(new CustomEvent("erp-sync-state-changed"));
}

/**
 * Applies remote cloud changes and deletion tombstones into local Dexie + Electron local-db JSON
 * while protecting any locally pending (unsynced) mutations from being overwritten.
 */
export async function applyRemoteDeltaPayload(
  changes: Record<string, any[]> | undefined,
  tombstones: any[] | undefined,
  source = "cloud-hub"
): Promise<{ updatedCount: number; deletedCount: number; collections: string[] }> {
  const touched = new Set<string>();
  let updatedCount = 0;
  let deletedCount = 0;

  // Read local pending IDs so remote polls never clobber unsynced offline edits
  const pendingRecords = await offlineDB.syncQueue
    .where("status")
    .anyOf(["PENDING", "SYNCING"])
    .toArray()
    .catch(() => []);
  const pendingIds = new Set(
    pendingRecords.map((r) => String(r.localId || r.payload?._id || "")).filter(Boolean)
  );

  if (changes && typeof changes === "object") {
    for (const [colName, docs] of Object.entries(changes)) {
      if (!Array.isArray(docs) || docs.length === 0) continue;
      const normCol = colName.toLowerCase();
      const table = (offlineDB as any)[normCol];
      if (!table) continue;

      const safeDocs: any[] = [];
      for (const raw of docs) {
        const docId = String(raw?._id || raw?.id || "").trim();
        if (!docId || pendingIds.has(docId)) continue;
        safeDocs.push({
          ...raw,
          _id: docId,
          syncStatus: "SYNCED",
        });
      }

      if (safeDocs.length > 0) {
        try {
          const count = await upsertRecordsByMongoId(table, safeDocs, "SYNCED");
          if (count > 0) {
            updatedCount += count;
            touched.add(normCol);
          }
        } catch (err) {
          console.warn(`[DeltaApplier] Failed upserting ${normCol}:`, err);
        }
      }
    }
  }

  if (Array.isArray(tombstones) && tombstones.length > 0) {
    for (const tomb of tombstones) {
      const normCol = String(tomb?.collection || "").toLowerCase();
      const docId = String(tomb?.docId || "").trim();
      if (!normCol || !docId || pendingIds.has(docId)) continue;

      const table = (offlineDB as any)[normCol];
      if (table) {
        try {
          const existing = await table.where("_id").equals(docId).first();
          if (existing) {
            const existingUpdated = Date.parse(
              toIsoTimestamp(existing.updatedAt) || "1970-01-01T00:00:00.000Z"
            );
            const deletedAtMs = Date.parse(toIsoTimestamp(tomb.deletedAt) || new Date().toISOString());
            if (deletedAtMs >= existingUpdated && existing.id) {
              await table.delete(existing.id);
              deletedCount++;
              touched.add(normCol);
            }
          }
        } catch {
          // ignore per-row delete error
        }
      }
    }
  }

  // Keep local Desktop Electron Next.js local-db/*.json synchronized alongside Dexie
  if (updatedCount > 0 || deletedCount > 0) {
    try {
      await fetch("/api/offline/apply-remote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Sync-Origin": "background-sync",
        },
        body: JSON.stringify({
          changes: changes || {},
          tombstones: tombstones || [],
        }),
      });
    } catch {
      // Non-fatal in remote web/offline
    }

    const colList = Array.from(touched);
    broadcastRemoteDataUpdated({
      collections: colList,
      updatedCount,
      deletedCount,
      source,
    });
  }

  return {
    updatedCount,
    deletedCount,
    collections: Array.from(touched),
  };
}
