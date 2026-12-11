"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { installOfflineFetchInterceptor } from "@/lib/offline/offlineFetchInterceptor";
import { startAutoSync, getSyncStats, syncPendingQueue, clearSyncedQueue, SyncStats } from "@/lib/offline/syncManager";
import { ensureOfflineDataSeeded } from "@/lib/offline/eagerSeeder";
import { SYNC_BACKUP_VERSION } from "@/lib/syncMetadata";

const CURRENT_BACKUP_VERSION = SYNC_BACKUP_VERSION;

interface SyncContextType extends SyncStats {
  syncNow: () => Promise<void>;
  clearSynced: () => Promise<void>;
  refreshStats: () => Promise<void>;
}

const defaultStats: SyncStats = {
  isOnline: true,
  isSyncing: false,
  pendingCount: 0,
  syncedCount: 0,
  failedCount: 0,
  status: "ONLINE",
  lastSyncStatus: null,
  lastSyncTime: null
};

const SyncContext = createContext<SyncContextType>({
  ...defaultStats,
  syncNow: async () => {},
  clearSynced: async () => {},
  refreshStats: async () => {}
});

export function OfflineSyncProvider({ children }: { children: ReactNode }) {
  const [stats, setStats] = useState<SyncStats>(defaultStats);

  const refreshStats = useCallback(async () => {
    try {
      const current = await getSyncStats();
      setStats(current);
    } catch {
      // non fatal
    }
  }, []);

  useEffect(() => {
    // 1. Install transparent fetch interceptor for 100% offline-first operation
    installOfflineFetchInterceptor();

    // 2. Non-destructive dataset hydration BEFORE starting incremental delta sync
    // (guarantees INITIAL_SEED_CURSOR is ready on first launch without redundant 12k-doc download)
    ensureOfflineDataSeeded()
      .catch(() => {})
      .finally(() => {
        refreshStats();
        startAutoSync();
      });

    // 3. Initial stats check
    refreshStats();

    // 5. Listen for real-time status & remote change events
    const handleSyncChange = () => {
      refreshStats();
    };

    window.addEventListener("erp-sync-state-changed", handleSyncChange);
    window.addEventListener("erp-remote-data-updated", handleSyncChange);
    window.addEventListener("online", handleSyncChange);
    window.addEventListener("offline", handleSyncChange);

    // 5-second polling interval for real-time stats accuracy
    const pollId = setInterval(refreshStats, 5000);

    return () => {
      window.removeEventListener("erp-sync-state-changed", handleSyncChange);
      window.removeEventListener("erp-remote-data-updated", handleSyncChange);
      window.removeEventListener("online", handleSyncChange);
      window.removeEventListener("offline", handleSyncChange);
      clearInterval(pollId);
    };
  }, [refreshStats]);

  const syncNow = async () => {
    await syncPendingQueue();
    await refreshStats();
  };

  const clearSynced = async () => {
    await clearSyncedQueue();
    await refreshStats();
  };

  return (
    <SyncContext.Provider value={{ ...stats, syncNow, clearSynced, refreshStats }}>
      {children}
    </SyncContext.Provider>
  );
}

export function useSync(): SyncContextType {
  return useContext(SyncContext);
}
