import { offlineDB, upsertRecordsByMongoId } from "@/lib/dexie";
import { generateOpId } from "@/lib/syncMetadata";
import {
  applyRemoteDeltaPayload,
  buildHubHeaders,
  getClientSyncConfig,
  getLastRealtimeError,
  pullIncrementalDelta,
  startRealtimeSyncListeners,
  stopRealtimeSyncListeners,
} from "./realtimeSync";

let isSyncRunning = false;
let pendingSyncFollowup = false;
let syncIntervalId: any = null;
let syncCompletedUntil = 0;
let lastSyncStatus: "SUCCESS" | "FAILED" | null = null;
let lastErrorMessage: string | undefined = undefined;
let autoSyncStarted = false;

export interface SyncStats {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  syncedCount: number;
  failedCount: number;
  outboxCount?: number;
  mode?: "cloud-hub" | "remote-hub" | "local-only";
  cloudSyncUrl?: string;
  businessId?: string;
  deviceId?: string;
  status: "ONLINE" | "OFFLINE" | "SYNCING" | "SYNC_COMPLETED" | "SYNC_FAILED" | "PENDING";
  lastSyncStatus: "SUCCESS" | "FAILED" | null;
  lastSyncTime: string | null;
  lastError?: string;
}

export function notifySyncStateChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("erp-sync-state-changed"));
  }
}

export async function getSyncStats(): Promise<SyncStats> {
  const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;

  try {
    const [pendingQueueCount, syncedCount, failedCount, lastSyncMeta, cfg] = await Promise.all([
      offlineDB.syncQueue.where("status").equals("PENDING").count(),
      offlineDB.syncQueue.where("status").equals("SYNCED").count(),
      offlineDB.syncQueue.where("status").equals("FAILED").count(),
      offlineDB.syncMeta.get("lastSyncTime"),
      getClientSyncConfig().catch(() => null),
    ]);

    let outboxCount = 0;
    if (isOnline) {
      try {
        const res = await fetch("/api/offline/outbox", {
          headers: { "X-Sync-Origin": "background-sync" },
          cache: "no-store",
        });
        if (res.ok) {
          const json = await res.json();
          outboxCount = Number(json?.count || 0);
        }
      } catch {}
    }

    const totalPending = pendingQueueCount + outboxCount;
    const lastSyncTime = lastSyncMeta?.value || null;
    const rtError = getLastRealtimeError();
    const hasCloudTransport = Boolean(cfg && (cfg.hasCloudBridge || cfg.cloudSyncUrl));
    const effectiveError = hasCloudTransport ? (lastErrorMessage || rtError || undefined) : undefined;

    let computedStatus: SyncStats["status"] = "ONLINE";
    if (!isOnline) {
      computedStatus = "OFFLINE";
    } else if (isSyncRunning) {
      computedStatus = "SYNCING";
    } else if (failedCount > 0 || (hasCloudTransport && lastSyncStatus === "FAILED" && Boolean(effectiveError))) {
      computedStatus = "SYNC_FAILED";
    } else if (totalPending > 0) {
      computedStatus = "PENDING";
    } else if (hasCloudTransport && Date.now() < syncCompletedUntil) {
      computedStatus = "SYNC_COMPLETED";
    } else {
      computedStatus = "ONLINE";
    }

    return {
      isOnline,
      isSyncing: isSyncRunning,
      pendingCount: totalPending,
      syncedCount,
      failedCount,
      outboxCount,
      mode: cfg?.mode || "local-only",
      cloudSyncUrl: cfg?.cloudSyncUrl || "",
      businessId: cfg?.businessId || "",
      deviceId: cfg?.deviceId || "",
      status: computedStatus,
      lastSyncStatus,
      lastSyncTime,
      lastError: effectiveError,
    };
  } catch (err) {
    console.warn("Failed to retrieve sync stats from IndexedDB:", err);
    return {
      isOnline,
      isSyncing: isSyncRunning,
      pendingCount: 0,
      syncedCount: 0,
      failedCount: 0,
      status: isOnline ? "ONLINE" : "OFFLINE",
      lastSyncStatus: null,
      lastSyncTime: null,
    };
  }
}

/**
 * Flush offline Dexie syncQueue (local business logic & DB persistence) AND
 * flush server-side _sync_outbox.json cleanly to Cloud Sync Hub (or Firestore).
 */
export async function syncPendingQueue(): Promise<{ synced: number; failed: number }> {
  if (typeof window === "undefined") return { synced: 0, failed: 0 };
  if (!navigator.onLine) {
    notifySyncStateChange();
    return { synced: 0, failed: 0 };
  }
  if (isSyncRunning) {
    pendingSyncFollowup = true;
    return { synced: 0, failed: 0 };
  }

  isSyncRunning = true;
  pendingSyncFollowup = false;
  notifySyncStateChange();

  let synced = 0;
  let failed = 0;

  try {
    const cfg = await getClientSyncConfig(true);

    // 1. Flush offline-queued browser operations FIFO against local/server ERP endpoints
    const pendingRecords = await offlineDB.syncQueue
      .where("status")
      .equals("PENDING")
      .sortBy("createdAt");

    for (const record of pendingRecords) {
      if (!record.id) continue;

      try {
        await offlineDB.syncQueue.update(record.id, { status: "SYNCING" });
        notifySyncStateChange();

        let httpMethod = record.method || "POST";
        let targetUrl = record.endpoint;
        const docId = record.localId || record.payload?._id || record.payload?.id || "";

        if (record.operation === "UPDATE") {
          httpMethod = "PUT";
          if (docId && !targetUrl.includes(docId)) {
            targetUrl = `${targetUrl.replace(/\/$/, "")}/${docId}`;
          }
        } else if (record.operation === "DELETE") {
          httpMethod = "DELETE";
          if (docId && !targetUrl.includes(docId)) {
            targetUrl = `${targetUrl.replace(/\/$/, "")}/${docId}`;
          }
        }

        const payloadWithMeta =
          record.operation !== "DELETE"
            ? {
                ...(record.payload || {}),
                opId: record.payload?.opId || generateOpId("q"),
                originDeviceId: record.payload?.originDeviceId || cfg.deviceId,
              }
            : undefined;

        const response = await fetch(targetUrl, {
          method: httpMethod,
          headers: {
            "Content-Type": "application/json",
            "X-Sync-Origin": "background-sync",
            "X-Alhadid-Device-Id": cfg.deviceId,
          },
          body: payloadWithMeta ? JSON.stringify(payloadWithMeta) : undefined,
        });

        if (response.ok) {
          const syncedTimestamp = new Date().toISOString();
          const resJson = await response.clone().json().catch(() => null);
          const serverDoc =
            resJson?.data && typeof resJson.data === "object" && !Array.isArray(resJson.data)
              ? resJson.data
              : null;
          const serverId = serverDoc ? String(serverDoc._id || serverDoc.id || "") : "";

          await offlineDB.syncQueue.update(record.id, {
            status: "SYNCED",
            syncedAt: syncedTimestamp,
            lastError: undefined,
          });

          const tableName = record.endpoint
            .split("?")[0]
            .replace(/^\/api\//, "")
            .replace(/\/.*/, "")
            .replace(/-/g, "")
            .toLowerCase();
          const table = (offlineDB as any)[tableName];
          if (table && docId) {
            try {
              const existing = await table.where("_id").equals(docId).first();
              if (serverDoc && serverId && serverId !== docId) {
                if (existing && existing.id) {
                  await table.delete(existing.id);
                }
                await upsertRecordsByMongoId(
                  table,
                  [{ ...serverDoc, _id: serverId, syncStatus: "SYNCED", updatedAt: serverDoc.updatedAt || syncedTimestamp }],
                  "SYNCED"
                );
              } else if (existing && existing.id) {
                await table.update(existing.id, {
                  syncStatus: "SYNCED",
                  updatedAt: serverDoc?.updatedAt || syncedTimestamp,
                });
              }
            } catch {}
          }

          if (!cfg.cloudSyncUrl) {
            await offlineDB.syncMeta.put({ key: "lastSyncTime", value: syncedTimestamp });
          }
          synced++;
        } else {
          const errText = await response.text().catch(() => "HTTP Error " + response.status);
          const newRetryCount = (record.retryCount || 0) + 1;
          lastErrorMessage = errText.substring(0, 150);
          await offlineDB.syncQueue.update(record.id, {
            status: newRetryCount >= 4 ? "FAILED" : "PENDING",
            retryCount: newRetryCount,
            lastError: errText.substring(0, 200),
          });
          failed++;
        }
      } catch (reqErr: any) {
        const newRetryCount = (record.retryCount || 0) + 1;
        lastErrorMessage = reqErr?.message || "Network connection failure";
        await offlineDB.syncQueue.update(record.id, {
          status: newRetryCount >= 4 ? "FAILED" : "PENDING",
          retryCount: newRetryCount,
          lastError: reqErr?.message || "Network connection failure",
        });
        failed++;
      }
    }

    // 2. Push persisted local server outbox operations -> Remote Cloud Sync Hub (or Firestore-connected Hub)
    if (cfg.cloudSyncUrl) {
      try {
        const outboxRes = await fetch("/api/offline/outbox", {
          headers: { "X-Sync-Origin": "background-sync" },
          cache: "no-store",
        });
        if (outboxRes.ok) {
          const outboxJson = await outboxRes.json();
          const ops: any[] = Array.isArray(outboxJson?.operations) ? outboxJson.operations : [];
          if (ops.length > 0) {
            const CHUNK_SIZE = 50;
            for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
              const chunk = ops.slice(i, i + CHUNK_SIZE);
              const pushRes = await fetch(`${cfg.cloudSyncUrl}/api/sync/push`, {
                method: "POST",
                headers: {
                  ...buildHubHeaders(cfg),
                  "X-Sync-Origin": "background-sync",
                },
                body: JSON.stringify({
                  businessId: cfg.businessId,
                  deviceId: cfg.deviceId,
                  operations: chunk,
                }),
              });

              if (!pushRes.ok) {
                const errMsg = await pushRes.text().catch(() => `Hub HTTP ${pushRes.status}`);
                lastErrorMessage = errMsg.slice(0, 150);
                failed += chunk.length;
                break;
              }

              const pushJson = await pushRes.json();
              const results: any[] = Array.isArray(pushJson?.results) ? pushJson.results : [];
              const ackedOpIds: string[] = [];
              const conflictPatches: Record<string, any[]> = {};

              for (const r of results) {
                if (r.status === "applied" || r.status === "duplicate-ignored" || r.status === "conflict") {
                  if (r.opId) ackedOpIds.push(String(r.opId));
                  synced++;
                  if (r.status === "conflict" && r.record && r.collection) {
                    if (!conflictPatches[r.collection]) conflictPatches[r.collection] = [];
                    conflictPatches[r.collection].push(r.record);
                  }
                } else {
                  failed++;
                  lastErrorMessage = r.reason || "Cloud hub rejected record";
                }
              }

              if (ackedOpIds.length > 0) {
                await fetch("/api/offline/outbox", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "X-Sync-Origin": "background-sync",
                  },
                  body: JSON.stringify({ ackedOpIds }),
                });
                const ts = pushJson.serverTime || new Date().toISOString();
                await offlineDB.syncMeta.put({ key: "lastSyncTime", value: ts });
              }

              if (Object.keys(conflictPatches).length > 0) {
                await applyRemoteDeltaPayload(conflictPatches, [], "conflict-resolution");
              }
            }
          }
        }
      } catch (hubErr: any) {
        lastErrorMessage = hubErr?.message || "Failed reaching Cloud Sync Hub";
        failed++;
      }
    }

    // 3. Pull incremental remote updates across all 37+ collections
    if (cfg.hasCloudBridge || cfg.cloudSyncUrl) {
      const pullRes = await pullIncrementalDelta();
      if (!pullRes.ok && pullRes.error) {
        lastErrorMessage = pullRes.error;
        failed++;
      }
    }

    const hasCloudTransport = Boolean(cfg.hasCloudBridge || cfg.cloudSyncUrl);
    if (!hasCloudTransport) {
      // Never claim a cloud sync succeeded when running in local-only mode without a Hub/Firebase bridge
      lastErrorMessage = undefined;
      lastSyncStatus = null;
    } else if (failed === 0) {
      lastErrorMessage = undefined;
      if (synced > 0) {
        lastSyncStatus = "SUCCESS";
        syncCompletedUntil = Date.now() + 6000;
      } else {
        lastSyncStatus = "SUCCESS";
      }
    } else {
      lastSyncStatus = "FAILED";
    }
  } catch (err: any) {
    console.error("Critical error during syncPendingQueue:", err);
    lastSyncStatus = "FAILED";
    lastErrorMessage = err?.message || "Critical sync error";
  } finally {
    isSyncRunning = false;
    notifySyncStateChange();
    if (pendingSyncFollowup && navigator.onLine) {
      pendingSyncFollowup = false;
      setTimeout(() => {
        syncPendingQueue().catch(() => {});
      }, 60);
    }
  }

  return { synced, failed };
}

/**
 * Cloud-to-Local: Pull incremental updates from Cloud Sync Hub / Firestore.
 */
export async function downloadCloudUpdates(): Promise<void> {
  if (typeof window === "undefined" || !navigator.onLine) return;
  const cfg = await getClientSyncConfig().catch(() => null);
  if (cfg && (cfg.hasCloudBridge || cfg.cloudSyncUrl)) {
    const res = await pullIncrementalDelta();
    if (!res.ok && res.error) {
      lastErrorMessage = res.error;
      lastSyncStatus = "FAILED";
      notifySyncStateChange();
    } else if (res.ok) {
      lastErrorMessage = undefined;
      lastSyncStatus = "SUCCESS";
      notifySyncStateChange();
    }
  }
}

export async function clearSyncedQueue(): Promise<number> {
  const deleted = await offlineDB.syncQueue.where("status").equals("SYNCED").delete();
  notifySyncStateChange();
  return deleted;
}

export function startAutoSync(): void {
  if (typeof window === "undefined") return;

  if (syncIntervalId) {
    clearInterval(syncIntervalId);
  }

  const triggerSync = () => {
    if (navigator.onLine) {
      notifySyncStateChange();
      startRealtimeSyncListeners().catch(() => {});
      syncPendingQueue().catch(() => {});
    }
  };

  if (!autoSyncStarted) {
    autoSyncStarted = true;
    window.addEventListener("online", () => {
      window.alhadidDesktop?.notifyNetworkOnline?.().catch(() => {});
      triggerSync();
    });
    window.addEventListener("focus", triggerSync);
    window.addEventListener("offline", () => {
      stopRealtimeSyncListeners();
      notifySyncStateChange();
    });
  }

  // 20s periodic incremental sync & retry fallback (SSE handles sub-second push between polls)
  syncIntervalId = setInterval(() => {
    if (navigator.onLine) {
      syncPendingQueue().catch(() => {});
    }
  }, 20000);

  if (navigator.onLine) {
    triggerSync();
  }
}
