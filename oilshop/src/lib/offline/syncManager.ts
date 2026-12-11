import { offlineDB, upsertRecordsByMongoId } from "@/lib/dexie";
import { generateOpId } from "@/lib/syncMetadata";
import {
  applyRemoteDeltaPayload,
  broadcastRemoteDataUpdated,
  buildHubHeaders,
  getClientSyncConfig,
  getLastRealtimeError,
  pullIncrementalDelta,
  startRealtimeSyncListeners,
  stopRealtimeSyncListeners,
} from "./realtimeSync";
import {
  DirectFirebaseHealth,
  getDirectFirebaseDiagnostics,
  pullIncrementalDirectFromFirebase,
  pushOutboxDirectToFirebase,
  verifyDirectFirebaseSession,
} from "./directFirebaseSync";

let isSyncRunning = false;
let pendingSyncFollowup = false;
let syncIntervalId: any = null;
let syncCompletedUntil = 0;
let lastSyncStatus: "SUCCESS" | "FAILED" | null = null;
let lastErrorMessage: string | undefined = undefined;
let autoSyncStarted = false;

export type HonestSyncStatus =
  | "ONLINE"
  | "OFFLINE"
  | "CONNECTING"
  | "CONNECTED_FIREBASE"
  | "SYNCING"
  | "SYNC_COMPLETED"
  | "PENDING"
  | "SYNC_FAILED"
  | "AUTH_REQUIRED"
  | "FIREBASE_NOT_CONFIGURED"
  | "PERMISSION_DENIED"
  | "CONFLICT_DETECTED"
  | "LOCAL_ONLY";

export interface SyncStats {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  syncedCount: number;
  failedCount: number;
  conflictCount: number;
  outboxCount?: number;
  mode?: "cloud-hub" | "firebase-direct" | "remote-hub" | "local-only";
  firebaseHealth?: DirectFirebaseHealth;
  authEmail?: string | null;
  cloudSyncUrl?: string;
  businessId?: string;
  deviceId?: string;
  status: HonestSyncStatus;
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
    const [pendingQueueCount, syncedCount, failedCount, conflictCount, lastSyncMeta, cfg] = await Promise.all([
      offlineDB.syncQueue.where("status").equals("PENDING").count(),
      offlineDB.syncQueue.where("status").equals("SYNCED").count(),
      offlineDB.syncQueue.where("status").equals("FAILED").count(),
      offlineDB.conflicts.where("status").equals("OPEN").count().catch(() => 0),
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
    const isDirectFirebase = cfg?.mode === "firebase-direct";
    const fbDiag = isDirectFirebase
      ? await verifyDirectFirebaseSession(cfg.businessId).catch(() => getDirectFirebaseDiagnostics())
      : getDirectFirebaseDiagnostics();

    const hasCloudTransport = Boolean(cfg && (cfg.hasCloudBridge || cfg.cloudSyncUrl || isDirectFirebase));
    const effectiveError = hasCloudTransport
      ? (isDirectFirebase ? (fbDiag.error || lastErrorMessage || rtError || undefined) : (lastErrorMessage || rtError || undefined))
      : undefined;

    let computedStatus: SyncStats["status"] = "LOCAL_ONLY";
    if (!isOnline) {
      computedStatus = "OFFLINE";
    } else if (isSyncRunning) {
      computedStatus = "SYNCING";
    } else if (conflictCount > 0) {
      computedStatus = "CONFLICT_DETECTED";
    } else if (!cfg || cfg.mode === "local-only") {
      computedStatus = "LOCAL_ONLY";
    } else if (isDirectFirebase) {
      if (fbDiag.health === "NOT_CONFIGURED") {
        computedStatus = "FIREBASE_NOT_CONFIGURED";
      } else if (fbDiag.health === "AUTH_REQUIRED") {
        computedStatus = "AUTH_REQUIRED";
      } else if (fbDiag.health === "PERMISSION_DENIED") {
        computedStatus = "PERMISSION_DENIED";
      } else if (fbDiag.health === "CONNECTING") {
        computedStatus = "CONNECTING";
      } else if (fbDiag.health === "QUOTA_EXCEEDED" || fbDiag.health === "NETWORK_ERROR" || failedCount > 0 || (lastSyncStatus === "FAILED" && Boolean(effectiveError))) {
        computedStatus = "SYNC_FAILED";
      } else if (totalPending > 0) {
        computedStatus = "PENDING";
      } else if (Date.now() < syncCompletedUntil) {
        computedStatus = "SYNC_COMPLETED";
      } else {
        computedStatus = "CONNECTED_FIREBASE";
      }
    } else {
      if (failedCount > 0 || (hasCloudTransport && lastSyncStatus === "FAILED" && Boolean(effectiveError))) {
        computedStatus = "SYNC_FAILED";
      } else if (totalPending > 0) {
        computedStatus = "PENDING";
      } else if (hasCloudTransport && Date.now() < syncCompletedUntil) {
        computedStatus = "SYNC_COMPLETED";
      } else {
        computedStatus = "ONLINE";
      }
    }

    return {
      isOnline,
      isSyncing: isSyncRunning,
      pendingCount: totalPending,
      syncedCount,
      failedCount,
      conflictCount,
      outboxCount,
      mode: cfg?.mode || "local-only",
      firebaseHealth: isDirectFirebase ? fbDiag.health : undefined,
      authEmail: isDirectFirebase ? fbDiag.email : null,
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
      conflictCount: 0,
      status: isOnline ? "LOCAL_ONLY" : "OFFLINE",
      lastSyncStatus: null,
      lastSyncTime: null,
    };
  }
}

/**
 * Flush offline Dexie syncQueue (local business logic & DB persistence) AND
 * flush server-side _sync_outbox.json cleanly to Cloud Sync Hub (or Firestore).
 */
export async function syncPendingQueue(
  options: { force?: boolean; collections?: string[] } = {}
): Promise<{ synced: number; failed: number; updatedCount?: number; deletedCount?: number }> {
  if (typeof window === "undefined") return { synced: 0, failed: 0 };
  if (!navigator.onLine) {
    notifySyncStateChange();
    return { synced: 0, failed: 0 };
  }
  if (isSyncRunning) {
    pendingSyncFollowup = true;
    return { synced: 0, failed: 0 };
  }

  let synced = 0;
  let failed = 0;
  let updatedCount = 0;
  let deletedCount = 0;

  try {
    const [cfg, pendingRecords] = await Promise.all([
      getClientSyncConfig(true),
      offlineDB.syncQueue.where("status").equals("PENDING").sortBy("createdAt"),
    ]);

    // Never flash "Syncing..." in Local-Only mode when zero local queue ops remain
    if (pendingRecords.length === 0 && cfg.mode === "local-only") {
      lastErrorMessage = undefined;
      lastSyncStatus = null;
      return { synced: 0, failed: 0, updatedCount: 0, deletedCount: 0 };
    }

    if (isSyncRunning) {
      pendingSyncFollowup = true;
      return { synced: 0, failed: 0 };
    }

    isSyncRunning = true;
    pendingSyncFollowup = false;
    notifySyncStateChange();

    // 1. Flush offline-queued browser operations FIFO against local/server ERP endpoints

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

    // 2. Push persisted local server outbox operations -> Direct Firebase OR Remote Cloud Sync Hub
    if (cfg.mode === "firebase-direct") {
      const directPush = await pushOutboxDirectToFirebase(cfg.businessId, cfg.deviceId, {
        force: options.force,
      });
      synced += directPush.synced;
      failed += directPush.failed;
      if (!directPush.ok) {
        lastErrorMessage = directPush.error || "Direct Firebase push failed";
        if (directPush.failed === 0) failed++;
      }

      const directPull = await pullIncrementalDirectFromFirebase(cfg.businessId, cfg.deviceId, {
        force: options.force,
        collections: options.collections,
      });
      updatedCount += directPull.updatedCount;
      deletedCount += directPull.deletedCount;
      if (!directPull.ok) {
        lastErrorMessage = directPull.error || "Direct Firebase pull failed";
        failed++;
      }
    } else if (cfg.cloudSyncUrl) {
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

    // 3. Pull incremental remote updates across Hub / Cloud Bridge when not in Direct Firebase mode
    if (cfg.mode !== "firebase-direct" && (cfg.hasCloudBridge || cfg.cloudSyncUrl)) {
      const pullRes = await pullIncrementalDelta({
        force: options.force,
        collections: options.collections,
      });
      updatedCount += pullRes.updatedCount;
      deletedCount += pullRes.deletedCount;
      if (!pullRes.ok && pullRes.error) {
        lastErrorMessage = pullRes.error;
        failed++;
      }
    }

    const hasCloudTransport = Boolean(cfg.mode === "firebase-direct" || cfg.hasCloudBridge || cfg.cloudSyncUrl);
    if (!hasCloudTransport) {
      // Never claim a cloud sync succeeded when running in local-only mode without a Hub/Firebase bridge
      lastErrorMessage = undefined;
      lastSyncStatus = null;
    } else if (failed === 0) {
      lastErrorMessage = undefined;
      lastSyncStatus = "SUCCESS";
      syncCompletedUntil = Date.now() + 6000;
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

  return { synced, failed, updatedCount, deletedCount };
}

/**
 * Interactive Refresh action:
 * Checks connectivity -> authenticates/verifies cloud -> pushes pending outbox ->
 * pulls incremental cloud deltas & tombstones into Dexie/local-db -> notifies local UI to re-query
 * without reloading the page.
 */
export async function refreshFromCloud(collections?: string[]): Promise<{
  ok: boolean;
  synced: number;
  failed: number;
  updatedCount: number;
  deletedCount: number;
  status: SyncStats["status"];
  error?: string;
}> {
  if (typeof window === "undefined") {
    return { ok: false, synced: 0, failed: 0, updatedCount: 0, deletedCount: 0, status: "OFFLINE", error: "window-unavailable" };
  }

  if (!navigator.onLine) {
    const stats = await getSyncStats();
    broadcastRemoteDataUpdated({ collections, source: "offline-refresh" });
    return {
      ok: false,
      synced: 0,
      failed: 0,
      updatedCount: 0,
      deletedCount: 0,
      status: stats.status,
      error: "Offline — showing locally stored records",
    };
  }

  const res = await syncPendingQueue({ force: true, collections });
  const stats = await getSyncStats();
  broadcastRemoteDataUpdated({
    collections,
    updatedCount: res.updatedCount || 0,
    deletedCount: res.deletedCount || 0,
    source: "manual-refresh",
  });

  const ok =
    res.failed === 0 &&
    stats.status !== "SYNC_FAILED" &&
    stats.status !== "AUTH_REQUIRED" &&
    stats.status !== "FIREBASE_NOT_CONFIGURED" &&
    stats.status !== "PERMISSION_DENIED";

  return {
    ok,
    synced: res.synced,
    failed: res.failed,
    updatedCount: res.updatedCount || 0,
    deletedCount: res.deletedCount || 0,
    status: stats.status,
    error: stats.lastError || (stats.status === "LOCAL_ONLY" ? "Local-Only mode active (no cloud sync configured)" : undefined),
  };
}

/**
 * Cloud-to-Local: Pull incremental updates from Cloud Sync Hub / Firestore.
 */
export async function downloadCloudUpdates(): Promise<void> {
  if (typeof window === "undefined" || !navigator.onLine) return;
  const cfg = await getClientSyncConfig().catch(() => null);
  if (cfg && (cfg.mode === "firebase-direct" || cfg.hasCloudBridge || cfg.cloudSyncUrl)) {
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
