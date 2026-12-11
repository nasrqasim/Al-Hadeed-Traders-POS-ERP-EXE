import { offlineDB, upsertRecordsByMongoId } from "@/lib/dexie";
import { notifySyncStateChange } from "./syncManager";
import { SYNC_BACKUP_VERSION } from "@/lib/syncMetadata";

const CURRENT_DATASET_VERSION = SYNC_BACKUP_VERSION;
let isSeeding = false;

export async function ensureOfflineDataSeeded(): Promise<boolean> {
  if (typeof window === "undefined" || isSeeding) return false;

  try {
    const storedVersion = localStorage.getItem("alhadid_dataset_version");
    const itemCount = await offlineDB.items.count();
    const invoiceCount = await offlineDB.invoices.count();

    // Already seeded with current version and has records
    if (storedVersion === CURRENT_DATASET_VERSION && itemCount > 0 && invoiceCount > 0) {
      return true;
    }

    isSeeding = true;
    console.log("[EagerSeeder] Initializing complete offline dataset for all 127 pages...");

    const response = await fetch("/api/offline/initial-seed", {
      headers: { "X-Sync-Origin": "background-sync" }
    });

    if (!response.ok) {
      console.warn("[EagerSeeder] Failed to fetch initial seed endpoint:", response.status);
      return false;
    }

    const json = await response.json();
    if (!json.ok || !json.data) {
      return false;
    }

    const { data } = json;

    // Bulk populate Dexie tables
    const tableKeys = Object.keys(data);
    for (const key of tableKeys) {
      const records = data[key];
      if (Array.isArray(records) && records.length > 0) {
        const table = (offlineDB as any)[key];
        if (table) {
          // Never overwrite locally modified PENDING offline records during background hydration
          const existingAll = await table.toArray().catch(() => []);
          const pendingIds = new Set(
            existingAll
              .filter((r: any) => r?.syncStatus === "PENDING")
              .map((r: any) => String(r._id || r.id || ""))
          );
          const formatted = records
            .filter((doc: any) => !pendingIds.has(String(doc._id || doc.id || "")))
            .map((doc: any) => ({
              ...doc,
              _id: String(doc._id || doc.id || `doc_${Math.random()}`),
              syncStatus: "SYNCED",
            }));
          if (formatted.length > 0) {
            await upsertRecordsByMongoId(table, formatted, "SYNCED");
          }
        }
      }
    }

    localStorage.setItem("alhadid_dataset_version", CURRENT_DATASET_VERSION);
    await offlineDB.syncMeta.put({ key: "initialSeedCompleted", value: new Date().toISOString() });
    await offlineDB.syncMeta.put({ key: "datasetVersion", value: CURRENT_DATASET_VERSION });

    console.log("[EagerSeeder] Complete offline dataset seeded successfully into Dexie IndexedDB.");
    notifySyncStateChange();
    return true;
  } catch (err) {
    console.error("[EagerSeeder] Error during initial offline seed:", err);
    return false;
  } finally {
    isSeeding = false;
  }
}
