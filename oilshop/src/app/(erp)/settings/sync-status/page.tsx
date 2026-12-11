"use client";

import { useEffect, useState, useCallback } from "react";
import ERPPageHeader from "@/components/erp/ui/ERPPageHeader";
import { useSync } from "@/components/providers/OfflineSyncProvider";
import { offlineDB, SyncConflictRecord, SyncQueueRecord } from "@/lib/dexie";
import {
  invalidateCachedSyncConfig,
  startRealtimeSyncListeners,
  stopRealtimeSyncListeners,
} from "@/lib/offline/realtimeSync";
import {
  getDirectFirebaseDiagnostics,
  resolveConflictRecord,
  signInDirectFirebaseUser,
  signOutDirectFirebaseUser,
  verifyDirectFirebaseSession,
} from "@/lib/offline/directFirebaseSync";
import {
  Wifi,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  Trash2,
  Clock,
  AlertCircle,
  Database,
  Cloud,
  Save,
  Lock,
  ShieldCheck,
  GitCompare,
  LogOut,
} from "lucide-react";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";

export default function SyncStatusPage() {
  const {
    isOnline,
    isSyncing,
    pendingCount,
    syncedCount,
    failedCount,
    conflictCount,
    status,
    lastSyncStatus,
    lastSyncTime,
    lastError,
    mode,
    authEmail,
    cloudSyncUrl: activeHubUrl,
    businessId: activeBusinessId,
    deviceId: activeDeviceId,
    syncNow,
    clearSynced,
    refreshStats,
  } = useSync();

  const [queueItems, setQueueItems] = useState<SyncQueueRecord[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
  const [isLoadingQueue, setIsLoadingQueue] = useState(true);
  const [isSyncingManual, setIsSyncingManual] = useState(false);
  const [clearing, setClearing] = useState(false);

  // Hub Config inputs (optional external Sync Hub fallback)
  const [hubUrlInput, setHubUrlInput] = useState("");
  const [businessIdInput, setBusinessIdInput] = useState("al-hadeed-traders-main");
  const [secretInput, setSecretInput] = useState("");
  const [savingHub, setSavingHub] = useState(false);
  const [hubMessage, setHubMessage] = useState<string | null>(null);
  const [hubError, setHubError] = useState<string | null>(null);

  // Direct Firebase Client SDK Sign-In (Deployment-Free Multi-PC Sync)
  const [fbEmailInput, setFbEmailInput] = useState("");
  const [fbPasswordInput, setFbPasswordInput] = useState("");
  const [fbBusy, setFbBusy] = useState(false);
  const [fbMessage, setFbMessage] = useState<string | null>(null);
  const [fbError, setFbError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/sync/config", { headers: { "X-Sync-Origin": "background-sync" }, cache: "no-store" })
      .then((r) => r.json())
      .then((cfg) => {
        if (cfg?.ok) {
          setHubUrlInput(cfg.cloudSyncUrl || "");
          setBusinessIdInput(cfg.businessId || "al-hadeed-traders-main");
        }
      })
      .catch(() => {});
  }, []);

  const persistTransportConfig = async (payload: Record<string, any>) => {
    if (typeof window !== "undefined" && window.alhadidDesktop?.setSyncConfig) {
      await window.alhadidDesktop.setSyncConfig(payload);
    }
    const res = await fetch("/api/sync/config", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sync-Origin": "background-sync" },
      body: JSON.stringify(payload),
    });
    return res.json();
  };

  const handleSaveHubConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHub(true);
    setHubMessage(null);
    setHubError(null);
    try {
      const normalizedUrl = hubUrlInput.trim().replace(/\/+$/, "");
      const effectiveBusinessId = businessIdInput.trim() || "al-hadeed-traders-main";
      const enteredSecret = secretInput.trim();
      const payload = {
        cloudSyncUrl: normalizedUrl,
        businessId: effectiveBusinessId,
        ...(enteredSecret ? { syncSecretToken: enteredSecret } : {}),
        ...(normalizedUrl
          ? { syncTransport: "remote-hub", firebaseDirectEnabled: false }
          : { syncTransport: "auto", firebaseDirectEnabled: false }),
      };

      // Handle explicit clearing / local-only save truthfully without claiming connected
      if (!normalizedUrl) {
        await persistTransportConfig(payload);
        stopRealtimeSyncListeners();
        invalidateCachedSyncConfig();
        await refreshStats();
        setHubError(
          "No Cloud Sync Hub URL provided. Saved in local-only mode — multi-PC sync and Firestore upload are inactive until Direct Firebase Sign-In or a Cloud Sync Hub URL is connected."
        );
        return;
      }

      if (!/^https?:\/\//i.test(normalizedUrl)) {
        setHubError(
          "Cloud Sync Hub URL must start with https:// or http:// (for example https://your-hub.vercel.app)."
        );
        return;
      }

      // Read existing stored secret if left blank so preflight checks real auth
      let effectiveSecret = enteredSecret;
      if (!effectiveSecret && typeof window !== "undefined" && window.alhadidDesktop?.getSyncConfig) {
        try {
          const existingCfg = await window.alhadidDesktop.getSyncConfig();
          effectiveSecret = String(existingCfg?.syncSecretToken || "").trim();
        } catch {}
      }

      // Step 1: Verify remote Cloud Sync Hub /api/sync/config reachability & Firestore bridge
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 9000);
      let remoteCfgRes: Response;
      try {
        remoteCfgRes = await fetch(`${normalizedUrl}/api/sync/config`, {
          cache: "no-store",
          signal: ac.signal,
        });
      } catch (netErr: any) {
        clearTimeout(timer);
        setHubError(
          `Cannot reach Cloud Sync Hub at ${normalizedUrl} (${netErr?.name === "AbortError" ? "request timed out" : netErr?.message || "network error"}). Ensure your Hub is deployed and online.`
        );
        return;
      }
      clearTimeout(timer);

      if (!remoteCfgRes.ok) {
        setHubError(
          `Cloud Sync Hub at ${normalizedUrl} returned HTTP ${remoteCfgRes.status}. Verify the deployed Hub URL is correct.`
        );
        return;
      }

      const remoteCfgJson = await remoteCfgRes.json().catch(() => null);
      if (!remoteCfgJson?.ok) {
        setHubError(
          `Invalid /api/sync/config response from ${normalizedUrl}. Ensure this URL hosts the Al Hadeed Traders Cloud Sync Hub.`
        );
        return;
      }
      if (!remoteCfgJson.hasCloudBridge) {
        setHubError(
          `Hub at ${normalizedUrl} is reachable (mode: ${remoteCfgJson.mode || "local-only"}), but is NOT connected to Cloud Firestore (hasCloudBridge=false). Check Firebase Admin credentials on the Hub server.`
        );
        return;
      }

      // Step 2: Verify Business ID + Shared Sync Token authentication against /api/sync/delta (fast bounded probe)
      const deltaAuthUrl = `${normalizedUrl}/api/sync/delta?businessId=${encodeURIComponent(effectiveBusinessId)}&collections=parties&since=${encodeURIComponent(new Date().toISOString())}`;
      const deltaAuthRes = await fetch(deltaAuthUrl, {
        headers: {
          "Content-Type": "application/json",
          "X-Alhadid-Business-Id": effectiveBusinessId,
          "X-Alhadid-Device-Id": activeDeviceId || "desktop-check",
          ...(effectiveSecret ? { "X-Alhadid-Sync-Secret": effectiveSecret } : {}),
        },
        cache: "no-store",
      });

      if (deltaAuthRes.status === 403) {
        const errJson = await deltaAuthRes.json().catch(() => ({}));
        setHubError(
          `Hub authentication rejected (403 ${errJson?.error || "Unauthorized"}): verify Business ID and Shared Sync Token match the Hub configuration.`
        );
        return;
      }
      if (!deltaAuthRes.ok) {
        setHubError(`Hub delta test failed with HTTP ${deltaAuthRes.status} while testing ${normalizedUrl}.`);
        return;
      }

      // Step 3: Persist verified configuration cleanly and start live synchronization
      const json = await persistTransportConfig(payload);
      if (json?.ok) {
        invalidateCachedSyncConfig();
        await startRealtimeSyncListeners();
        await refreshStats();
        setSecretInput("");
        setHubMessage(`Cloud Sync Hub verified & connected (${normalizedUrl} • Firestore active).`);
        syncNow().catch(() => {});
      } else {
        setHubError(json?.error || "Failed to save sync hub settings.");
      }
    } catch (err: any) {
      setHubError(err?.message || "Failed to save sync hub settings.");
    } finally {
      setSavingHub(false);
    }
  };

  const handleDirectFirebaseConnect = async () => {
    setFbBusy(true);
    setFbMessage(null);
    setFbError(null);
    try {
      const targetBusinessId = businessIdInput.trim() || activeBusinessId || "al-hadeed-traders-main";
      await persistTransportConfig({
        businessId: targetBusinessId,
        cloudSyncUrl: "",
        syncTransport: "firebase-direct",
        firebaseDirectEnabled: true,
      });
      invalidateCachedSyncConfig();

      let diag = getDirectFirebaseDiagnostics();
      if (fbEmailInput.trim() && fbPasswordInput) {
        diag = await signInDirectFirebaseUser(fbEmailInput, fbPasswordInput, targetBusinessId);
      } else {
        diag = await verifyDirectFirebaseSession(targetBusinessId, { forceProbe: true });
      }

      if (diag.health === "CONNECTED") {
        setFbPasswordInput("");
        setFbMessage(
          `Connected directly to Google Cloud Firestore (${diag.email || diag.uid} • Role: ${diag.memberRole || "member"} • Business: ${diag.memberBusinessId}). Zero Vercel or Hub server needed!`
        );
        await startRealtimeSyncListeners();
        syncNow().catch(() => {});
      } else {
        setFbError(diag.error || `Firebase status: ${diag.health}`);
      }
      await refreshStats();
    } catch (err: any) {
      setFbError(err?.message || "Failed to connect direct Firebase sync.");
    } finally {
      setFbBusy(false);
    }
  };

  const handleDirectFirebaseDisconnect = async () => {
    setFbBusy(true);
    setFbMessage(null);
    setFbError(null);
    try {
      await signOutDirectFirebaseUser();
      await persistTransportConfig({
        syncTransport: "local-only",
        firebaseDirectEnabled: false,
      });
      invalidateCachedSyncConfig();
      await refreshStats();
      setFbMessage("Signed out of Direct Firebase Sync and switched to Local-Only mode.");
    } finally {
      setFbBusy(false);
    }
  };

  const handleResolveConflict = async (conflictId: string, resolution: "keep-cloud" | "keep-local") => {
    setResolvingId(conflictId);
    try {
      const res = await resolveConflictRecord(
        conflictId,
        resolution,
        activeBusinessId || "al-hadeed-traders-main",
        activeDeviceId || "desktop-client"
      );
      if (!res.ok && res.error) {
        setFbError(res.error);
      }
      await fetchQueue();
      await refreshStats();
    } finally {
      setResolvingId(null);
    }
  };

  const fetchQueue = useCallback(async () => {
    try {
      const [items, openConflicts] = await Promise.all([
        offlineDB.syncQueue.toArray(),
        offlineDB.conflicts.where("status").equals("OPEN").toArray().catch(() => []),
      ]);
      items.sort((a, b) => {
        if (a.status === "FAILED" && b.status !== "FAILED") return -1;
        if (a.status !== "FAILED" && b.status === "FAILED") return 1;
        if (a.status === "PENDING" && b.status !== "PENDING") return -1;
        if (a.status !== "PENDING" && b.status === "PENDING") return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      setQueueItems(items);
      setConflicts(openConflicts);
    } catch (e) {
      console.error("Failed to load sync queue:", e);
    } finally {
      setIsLoadingQueue(false);
    }
  }, []);

  useEffect(() => {
    fetchQueue();
    const interval = setInterval(() => {
      fetchQueue();
      refreshStats();
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchQueue, refreshStats]);

  const handleSyncNow = async () => {
    setIsSyncingManual(true);
    try {
      await syncNow();
      await fetchQueue();
    } finally {
      setIsSyncingManual(false);
    }
  };

  const handleRetryFailed = async () => {
    setIsSyncingManual(true);
    try {
      const failed = await offlineDB.syncQueue.where("status").equals("FAILED").toArray();
      for (const item of failed) {
        if (item.id) {
          await offlineDB.syncQueue.update(item.id, { status: "PENDING", retryCount: 0 });
        }
      }
      await syncNow();
      await fetchQueue();
    } finally {
      setIsSyncingManual(false);
    }
  };

  const handleClearSynced = async () => {
    if (!confirm("Are you sure you want to clear all synced items from the history?")) return;
    setClearing(true);
    try {
      await clearSynced();
      await fetchQueue();
    } finally {
      setClearing(false);
    }
  };

  const isLocalOnlyMode = !mode || mode === "local-only";
  const isDirectMode = mode === "firebase-direct";
  const hasVerifiedCloudSync =
    !isLocalOnlyMode &&
    lastSyncStatus === "SUCCESS" &&
    status !== "SYNC_FAILED" &&
    status !== "AUTH_REQUIRED" &&
    status !== "FIREBASE_NOT_CONFIGURED" &&
    status !== "PERMISSION_DENIED" &&
    failedCount === 0 &&
    conflictCount === 0;

  let statusBannerText = "Connected - Verifying Sync...";
  let statusBannerBg = "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400";
  let statusIcon = <CheckCircle2 size={20} className="text-emerald-500 shrink-0" />;

  if (!isOnline || status === "OFFLINE") {
    statusBannerText = `You are Offline - ${pendingCount} Records Pending`;
    statusBannerBg = "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-400";
    statusIcon = <WifiOff size={20} className="text-rose-500 shrink-0" />;
  } else if (status === "CONFLICT_DETECTED" || conflictCount > 0) {
    statusBannerText = `Conflict Detected - ${conflictCount} Record(s) Need Manual Review`;
    statusBannerBg = "bg-orange-500/10 border-orange-500/30 text-orange-800 dark:text-orange-300";
    statusIcon = <GitCompare size={20} className="text-orange-500 shrink-0" />;
  } else if (isLocalOnlyMode) {
    statusBannerText =
      pendingCount > 0
        ? `Local-Only Mode - ${pendingCount} Unsynced Local Records Waiting for Cloud`
        : "Local-Only Mode - Not Connected to Cloud Sync Hub";
    statusBannerBg = "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300";
    statusIcon = <AlertCircle size={20} className="text-amber-500 shrink-0" />;
  } else if (status === "FIREBASE_NOT_CONFIGURED") {
    statusBannerText = "Firebase Not Configured - Enable Email/Password Auth in Firebase Console";
    statusBannerBg = "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300";
    statusIcon = <AlertCircle size={20} className="text-amber-500 shrink-0" />;
  } else if (status === "AUTH_REQUIRED") {
    statusBannerText = "Authentication Required - Sign In to Firebase Direct Sync Below";
    statusBannerBg = "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300";
    statusIcon = <Lock size={20} className="text-amber-500 shrink-0" />;
  } else if (status === "PERMISSION_DENIED") {
    statusBannerText = "Permission Denied - Firestore Security Rules Rejected Access";
    statusBannerBg = "bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-400";
    statusIcon = <AlertCircle size={20} className="text-red-500 shrink-0" />;
  } else if (failedCount > 0 || status === "SYNC_FAILED") {
    statusBannerText =
      failedCount > 0
        ? `${failedCount} Records Failed Sync (Retrying)`
        : isDirectMode
        ? "Direct Firebase Sync Failed"
        : "Cloud Sync Failed - Check Hub URL or Shared Token";
    statusBannerBg = "bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-400";
    statusIcon = <AlertCircle size={20} className="text-red-500 shrink-0" />;
  } else if (pendingCount > 0) {
    statusBannerText = `${pendingCount} Records Pending Sync to Cloud`;
    statusBannerBg = "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400";
    statusIcon = <Clock size={20} className="text-amber-500 shrink-0" />;
  } else if (hasVerifiedCloudSync) {
    statusBannerText = "All Data Synced - 0 Pending";
  } else if (status === "CONNECTED_FIREBASE") {
    statusBannerText = "Connected to Firebase (Direct Cloud Sync)";
  }

  return (
    <div className="space-y-6">
      <ERPPageHeader
        title="Sync Status / Sync Center"
        description="Monitor offline-first local database storage and background multi-PC synchronization to Firebase."
      />

      {/* PWA App Installation Card */}
      <InstallAppButton variant="card" />

      {/* Optional Multi-PC Cloud Sync Hub Form (Kept first with type=submit for Hub compatibility) */}
      <form
        onSubmit={handleSaveHubConfig}
        className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-maroon-50 text-maroon-800 dark:bg-maroon-950 dark:text-maroon-300">
              <Cloud size={18} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">Multi-PC Cloud Sync Configuration</h3>
              <p className="text-xs text-slate-500">
                Mode: <span className="font-bold text-slate-700 dark:text-slate-200">{mode || "local-only"}</span>
                {activeDeviceId ? ` • Device: ${activeDeviceId}` : ""}
                {activeBusinessId ? ` • Business: ${activeBusinessId}` : ""}
                {authEmail ? ` • Firebase User: ${authEmail}` : ""}
              </p>
            </div>
          </div>
          {activeHubUrl ? (
            <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              Hub: {activeHubUrl}
            </span>
          ) : isDirectMode ? (
            <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              Direct Firebase Client SDK (Zero Server)
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              Cloud Sync Hub URL (optional if using Direct Firebase below)
            </label>
            <input
              type="text"
              value={hubUrlInput}
              onChange={(e) => setHubUrlInput(e.target.value)}
              placeholder="https://your-sync-hub.example.com or http://192.168.1.10:34711"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-950 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Business ID</label>
            <input
              type="text"
              value={businessIdInput}
              onChange={(e) => setBusinessIdInput(e.target.value)}
              placeholder="al-hadeed-traders-main"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-950 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Shared Sync Token (optional)</label>
            <input
              type="password"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder="Leave blank if unchanged"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">
            Zero Firebase Admin keys are stored inside the EXE. Use Direct Firebase Sync below for deployment-free multi-PC sync, or optionally connect a LAN/Hub server here.
          </p>
          <button
            type="submit"
            disabled={savingHub}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-maroon-800 text-white text-xs font-bold hover:bg-maroon-900 disabled:opacity-50 cursor-pointer"
          >
            <Save size={13} />
            <span>{savingHub ? "Saving..." : "Save & Connect Hub"}</span>
          </button>
        </div>

        {hubMessage && (
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{hubMessage}</p>
        )}
        {hubError && (
          <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">{hubError}</p>
        )}
      </form>

      {/* Deployment-Free Direct Firebase Client SDK Sync Panel */}
      <div
        data-testid="direct-firebase-sync-card"
        className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                Direct Firebase Cloud Sync (Deployment-Free — No Server / No Vercel Needed)
              </h3>
              <p className="text-xs text-slate-500">
                Sign in with your authorized Firebase email &amp; password so this PC syncs directly with Google Cloud Firestore while reading strictly from its local database.
              </p>
            </div>
          </div>
          {isDirectMode && (
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              {status === "CONNECTED_FIREBASE" || status === "SYNC_COMPLETED"
                ? `Active (${authEmail || "Authenticated"})`
                : status}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              Firebase Account Email
            </label>
            <input
              type="email"
              data-testid="firebase-direct-email"
              value={fbEmailInput}
              onChange={(e) => setFbEmailInput(e.target.value)}
              placeholder={authEmail || "operator@alhadeedtraders.com"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-950 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              Firebase Account Password
            </label>
            <input
              type="password"
              data-testid="firebase-direct-password"
              value={fbPasswordInput}
              onChange={(e) => setFbPasswordInput(e.target.value)}
              placeholder="Enter Firebase password to authenticate"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">
            Security enforced via Firebase Authentication + Firestore Rules (`business_members/&#123;uid&#125;` matching `{businessIdInput || "al-hadeed-traders-main"}`).
          </p>
          <div className="flex items-center gap-2">
            {isDirectMode && (
              <button
                type="button"
                onClick={handleDirectFirebaseDisconnect}
                disabled={fbBusy}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
              >
                <LogOut size={13} />
                <span>Sign Out Firebase</span>
              </button>
            )}
            <button
              type="button"
              data-testid="firebase-direct-connect-btn"
              onClick={handleDirectFirebaseConnect}
              disabled={fbBusy || !isOnline}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              <ShieldCheck size={13} />
              <span>
                {fbBusy
                  ? "Connecting Firebase..."
                  : fbEmailInput.trim() && fbPasswordInput
                  ? "Sign In & Enable Direct Firebase Sync"
                  : "Enable / Verify Direct Firebase Sync"}
              </span>
            </button>
          </div>
        </div>

        {fbMessage && (
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{fbMessage}</p>
        )}
        {fbError && (
          <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">{fbError}</p>
        )}
      </div>

      {/* Real-Time Status Banner */}
      <div className={`p-4 rounded-2xl border flex items-center justify-between transition-all ${statusBannerBg}`}>
        <div className="flex items-center gap-3">
          {statusIcon}
          <div>
            <h3 className="text-base font-black tracking-tight">{statusBannerText}</h3>
            <p className="text-xs opacity-80 mt-0.5">
              Auto-refreshes every 5 seconds •{" "}
              {!isOnline
                ? "Operating in local IndexedDB storage"
                : isLocalOnlyMode
                ? "Local storage active (not connected to cloud — this PC only)"
                : status === "AUTH_REQUIRED" || status === "FIREBASE_NOT_CONFIGURED" || status === "PERMISSION_DENIED"
                ? lastError || status
                : status === "SYNC_FAILED" || failedCount > 0
                ? `Cloud sync error${lastError ? `: ${lastError}` : ""}`
                : hasVerifiedCloudSync
                ? isDirectMode
                  ? "Direct Firebase Firestore connected & verified"
                  : "Cloud Sync Hub connected & verified"
                : isDirectMode
                ? "Connected to Direct Firebase Firestore..."
                : "Connecting to Cloud Sync Hub..."}
              {!isLocalOnlyMode && lastSyncTime && ` • Last synced: ${new Date(lastSyncTime).toLocaleTimeString()}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {failedCount > 0 && (
            <button
              onClick={handleRetryFailed}
              disabled={isSyncing || isSyncingManual || !isOnline}
              className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-bold hover:bg-red-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
            >
              <RefreshCw size={14} className={isSyncing || isSyncingManual ? "animate-spin" : ""} />
              Retry Failed ({failedCount})
            </button>
          )}

          <button
            onClick={handleSyncNow}
            disabled={isSyncing || isSyncingManual || !isOnline}
            className="flex items-center gap-2 px-4 py-2 bg-maroon-800 text-white rounded-xl text-xs font-bold hover:bg-maroon-900 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
          >
            <RefreshCw size={14} className={isSyncing || isSyncingManual ? "animate-spin" : ""} />
            {isSyncing || isSyncingManual ? "Syncing Now..." : "Sync Now"}
          </button>

          <button
            onClick={handleClearSynced}
            disabled={clearing || syncedCount === 0}
            className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
          >
            <Trash2 size={14} />
            Clear Synced Data
          </button>
        </div>
      </div>

      {/* Conflict Resolution Center (only shown when conflicts exist) */}
      {conflicts.length > 0 && (
        <div
          data-testid="sync-conflict-center"
          className="bg-orange-50 dark:bg-orange-950/30 p-6 rounded-2xl border border-orange-200 dark:border-orange-900/50 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <GitCompare size={18} className="text-orange-600" />
              <h3 className="text-sm font-black text-orange-900 dark:text-orange-200">
                Detected Sync Conflicts ({conflicts.length}) — Choose Which Version to Preserve
              </h3>
            </div>
          </div>
          <div className="space-y-3">
            {conflicts.map((c) => (
              <div
                key={c.conflictId}
                className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-orange-200 dark:border-orange-800 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <p className="font-black text-slate-900 dark:text-white">
                    Collection: <span className="uppercase">{c.collection}</span> • Doc ID:{" "}
                    <span className="font-mono">{c.docId}</span>
                  </p>
                  <p className="text-slate-500">
                    Reason: {c.reason} • Conflicting fields:{" "}
                    <span className="font-bold text-orange-700 dark:text-orange-300">
                      {c.conflictingFields.join(", ") || "record snapshot"}
                    </span>{" "}
                    • Detected {new Date(c.detectedAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={resolvingId === c.conflictId}
                    onClick={() => handleResolveConflict(c.conflictId, "keep-cloud")}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    Keep Cloud Version
                  </button>
                  <button
                    type="button"
                    disabled={resolvingId === c.conflictId}
                    onClick={() => handleResolveConflict(c.conflictId, "keep-local")}
                    className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    Keep Local Version (Push)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-rose-50 dark:bg-rose-950 text-rose-600 rounded-xl flex items-center justify-center">
            <Clock size={24} />
          </div>
          <div>
            <p className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Pending Offline Records</p>
            <h4 className="text-2xl font-black text-slate-900 dark:text-white">{pendingCount}</h4>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950 text-emerald-600 rounded-xl flex items-center justify-center">
            <CheckCircle2 size={24} />
          </div>
          <div>
            <p className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Total Synced Data</p>
            <h4 className="text-2xl font-black text-slate-900 dark:text-white">{syncedCount}</h4>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-50 dark:bg-blue-950 text-blue-600 rounded-xl flex items-center justify-center">
            <Database size={24} />
          </div>
          <div>
            <p className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Local Database</p>
            <h4 className="text-lg font-black text-slate-900 dark:text-white">IndexedDB (Active)</h4>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${isOnline ? "bg-emerald-50 dark:bg-emerald-950 text-emerald-600" : "bg-rose-50 dark:bg-rose-950 text-rose-600"}`}>
            {isOnline ? <Wifi size={24} /> : <WifiOff size={24} />}
          </div>
          <div>
            <p className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Network Status</p>
            <h4
              className={`text-lg font-black ${
                !isOnline
                  ? "text-rose-600"
                  : isLocalOnlyMode
                  ? "text-amber-600"
                  : status === "SYNC_FAILED" || status === "PERMISSION_DENIED"
                  ? "text-red-600"
                  : status === "AUTH_REQUIRED" || status === "FIREBASE_NOT_CONFIGURED"
                  ? "text-amber-600"
                  : "text-emerald-600"
              }`}
            >
              {!isOnline
                ? "Offline Mode"
                : isLocalOnlyMode
                ? "Local Only"
                : status === "AUTH_REQUIRED"
                ? "Auth Required"
                : status === "FIREBASE_NOT_CONFIGURED"
                ? "Firebase Setup Needed"
                : status === "PERMISSION_DENIED"
                ? "Permission Denied"
                : status === "SYNC_FAILED"
                ? "Sync Error"
                : isDirectMode
                ? "Connected (Firebase Direct)"
                : mode === "cloud-hub"
                ? "Online (Firestore Hub)"
                : "Online (Cloud Hub)"}
            </h4>
          </div>
        </div>
      </div>

      {/* Sync Queue Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-black text-slate-900 dark:text-white">Data Sync Queue (FIFO Order)</h3>
            <p className="text-xs text-slate-500 mt-1">Pending items sync automatically oldest first when online.</p>
          </div>
          <span className="text-xs font-bold px-3 py-1 bg-slate-100 dark:bg-slate-800 rounded-full text-slate-600 dark:text-slate-300">
            Total Items: {queueItems.length}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                <th className="px-6 py-4">#</th>
                <th className="px-6 py-4">Page / Module</th>
                <th className="px-6 py-4">Type</th>
                <th className="px-6 py-4">Operation</th>
                <th className="px-6 py-4">Record ID / Ref</th>
                <th className="px-6 py-4">Date / Time</th>
                <th className="px-6 py-4 text-center">Status</th>
                <th className="px-6 py-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {isLoadingQueue ? (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-slate-400 font-bold">
                    Loading local database queue...
                  </td>
                </tr>
              ) : queueItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-slate-400">
                    <CheckCircle2 size={36} className="mx-auto text-emerald-500 mb-2 opacity-50" />
                    <p className="font-bold text-slate-700 dark:text-slate-300">
                      {isLocalOnlyMode
                        ? "0 Queued Browser Operations (Local-Only)"
                        : hasVerifiedCloudSync
                        ? "All Data Synced - 0 Pending"
                        : `${statusBannerText}`}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {isLocalOnlyMode
                        ? "Data is saved strictly on this PC. Enable Direct Firebase Sync or configure a Cloud Sync Hub above to sync across PCs."
                        : "Local ERP UI always reads from your independent PC database."}
                    </p>
                  </td>
                </tr>
              ) : (
                queueItems.map((item, idx) => (
                  <tr key={item.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-6 py-4 text-slate-400 font-medium">{idx + 1}</td>
                    <td className="px-6 py-4 font-bold text-slate-900 dark:text-white">
                      {item.module || "General Record"}
                    </td>
                    <td className="px-6 py-4 font-semibold text-slate-600 dark:text-slate-300 capitalize">
                      {item.type || "record"}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                          item.operation === "CREATE"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                            : item.operation === "UPDATE"
                            ? "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                            : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                        }`}
                      >
                        {item.operation}
                      </span>
                    </td>
                    <td className="px-6 py-4 font-mono text-[11px] text-slate-500">{item.localId}</td>
                    <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                      {new Date(item.createdAt).toLocaleString()}
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                          item.status === "SYNCED"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                            : item.status === "SYNCING"
                            ? "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 animate-pulse"
                            : item.status === "FAILED"
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                            : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                        }`}
                      >
                        {item.status === "SYNCED" && <CheckCircle2 size={10} />}
                        {item.status === "SYNCING" && <RefreshCw size={10} className="animate-spin" />}
                        {item.status}
                        {(item.retryCount || 0) > 0 && ` (${item.retryCount}x)`}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      {item.lastError ? (
                        <span className="text-[10px] text-rose-500 font-medium truncate max-w-[200px] inline-block" title={item.lastError}>
                          {item.lastError}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {item.syncedAt ? `Synced at ${new Date(item.syncedAt).toLocaleTimeString()}` : "Queued"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
