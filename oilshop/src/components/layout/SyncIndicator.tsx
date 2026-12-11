"use client";

import Link from "next/link";
import { useSync } from "@/components/providers/OfflineSyncProvider";
import {
  Wifi,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  CloudOff,
  Lock,
  ShieldAlert,
  GitCompare,
} from "lucide-react";

export default function SyncIndicator() {
  const {
    isOnline,
    isSyncing,
    pendingCount,
    failedCount,
    conflictCount,
    status,
    lastSyncTime,
    lastError,
    mode,
    authEmail,
    syncNow,
  } = useSync();

  const lastSyncLabel = lastSyncTime
    ? `Last synced: ${new Date(lastSyncTime).toLocaleTimeString()}`
    : "Not synced with cloud yet";

  const handleManualSync = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isOnline || isSyncing) return;
    syncNow().catch(() => {});
  };

  let href = "/settings/sync-status";
  let wrapperClass =
    "flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 text-emerald-100 border border-emerald-400/30 rounded-full text-[11px] font-bold hover:bg-emerald-500/30 transition-all cursor-pointer shadow-sm";
  let dotClass = "w-2 h-2 rounded-full bg-emerald-400";
  let icon = <Wifi size={13} className="text-emerald-300" />;
  let label = "Connected (Hub)";
  let title = `Connected (${lastSyncLabel})`;

  if (!isOnline || status === "OFFLINE") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-rose-500/20 text-rose-100 border border-rose-400/30 rounded-full text-[11px] font-bold hover:bg-rose-500/30 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-rose-500 animate-pulse";
    icon = <WifiOff size={13} className="text-rose-300" />;
    label =
      pendingCount > 0
        ? `Offline — Changes Saved Locally (${pendingCount})`
        : "Offline — Changes Saved Locally";
    title = `Offline Mode — Changes saved locally (${lastSyncLabel})`;
  } else if (isSyncing || status === "SYNCING") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-amber-500/20 text-amber-100 border border-amber-400/30 rounded-full text-[11px] font-bold hover:bg-amber-500/30 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-amber-400 animate-ping";
    icon = <RefreshCw size={13} className="text-amber-300 animate-spin" />;
    label = "Syncing...";
    title = `Synchronizing with cloud (${lastSyncLabel})`;
  } else if (status === "CONFLICT_DETECTED" || conflictCount > 0) {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-orange-500/25 text-orange-100 border border-orange-400/40 rounded-full text-[11px] font-bold hover:bg-orange-500/35 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-orange-400 animate-pulse";
    icon = <GitCompare size={13} className="text-orange-300" />;
    label = `Conflict Detected (${conflictCount})`;
    title = `${conflictCount} record sync conflict(s) need review in Sync Center.`;
  } else if (status === "FIREBASE_NOT_CONFIGURED") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-amber-500/25 text-amber-100 border border-amber-400/40 rounded-full text-[11px] font-bold hover:bg-amber-500/35 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-amber-400";
    icon = <AlertTriangle size={13} className="text-amber-300" />;
    label = "Firebase Not Configured";
    title = lastError || "Enable Email/Password Auth in Firebase Console -> Authentication.";
  } else if (status === "AUTH_REQUIRED") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-amber-500/25 text-amber-100 border border-amber-400/40 rounded-full text-[11px] font-bold hover:bg-amber-500/35 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-amber-300";
    icon = <Lock size={13} className="text-amber-200" />;
    label = "Authentication Required";
    title = lastError || "Sign in to Firebase in Sync Settings to synchronize across PCs.";
  } else if (status === "PERMISSION_DENIED") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-red-500/25 text-red-100 border border-red-400/40 rounded-full text-[11px] font-bold hover:bg-red-500/35 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-red-400";
    icon = <ShieldAlert size={13} className="text-red-300" />;
    label = "Permission Denied";
    title = lastError || "Firestore rejected access — verify business_members authorization & rules.";
  } else if (status === "CONNECTING") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-sky-500/20 text-sky-100 border border-sky-400/30 rounded-full text-[11px] font-bold hover:bg-sky-500/30 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-sky-300 animate-pulse";
    icon = <RefreshCw size={13} className="text-sky-200 animate-spin" />;
    label = "Connecting to Firebase";
    title = "Verifying Firebase Authentication and Firestore access...";
  } else if (status === "SYNC_FAILED" || failedCount > 0) {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-red-500/25 text-red-100 border border-red-400/40 rounded-full text-[11px] font-bold hover:bg-red-500/35 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-red-400 animate-pulse";
    icon = <AlertTriangle size={13} className="text-red-300" />;
    label = "Sync Failed";
    title = lastError ? `Sync failed: ${lastError}` : `Sync failed (${failedCount} failed) — Click to inspect`;
  } else if (status === "PENDING" || pendingCount > 0) {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-amber-500/20 text-amber-100 border border-amber-400/30 rounded-full text-[11px] font-bold hover:bg-amber-500/30 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-amber-400";
    icon = <RefreshCw size={13} className="text-amber-300" />;
    label = `Pending Changes (${pendingCount})`;
    title = `${pendingCount} local changes queued for cloud sync (${lastSyncLabel})`;
  } else if (mode === "local-only" || status === "LOCAL_ONLY") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-slate-500/25 text-slate-100 border border-white/25 rounded-full text-[11px] font-bold hover:bg-white/20 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-sky-300";
    icon = <CloudOff size={13} className="text-sky-200" />;
    label = "Local Only";
    title = "Standalone offline DB active. Click Sync Settings to sign into Firebase Direct Sync or connect a Hub.";
  } else if (status === "SYNC_COMPLETED") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-emerald-500/25 text-emerald-100 border border-emerald-400/40 rounded-full text-[11px] font-bold hover:bg-emerald-500/35 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-emerald-400";
    icon = <CheckCircle2 size={13} className="text-emerald-300" />;
    label = "All Changes Synced";
    title = `${authEmail ? `Firebase Direct (${authEmail}) • ` : ""}${lastSyncLabel}`;
  } else if (status === "CONNECTED_FIREBASE" || mode === "firebase-direct") {
    label = "Connected to Firebase";
    title = `Direct Firebase Sync active${authEmail ? ` (${authEmail})` : ""} • ${lastSyncLabel}`;
  } else {
    label = "Online — Synced";
  }

  return (
    <div className="flex items-center gap-1" data-testid="navbar-sync-indicator">
      <Link href={href} className={wrapperClass} title={title} data-testid="sync-status-badge">
        <span className={dotClass} />
        {icon}
        <span className="whitespace-nowrap">{label}</span>
      </Link>
      <button
        type="button"
        onClick={handleManualSync}
        disabled={!isOnline || isSyncing}
        data-testid="navbar-sync-now-btn"
        title={`Sync Now (${lastSyncLabel})`}
        className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/90 disabled:opacity-40 transition-all cursor-pointer"
      >
        <RefreshCw size={12} className={isSyncing ? "animate-spin" : ""} />
      </button>
    </div>
  );
}
