"use client";

import Link from "next/link";
import { useSync } from "@/components/providers/OfflineSyncProvider";
import { Wifi, WifiOff, RefreshCw, CheckCircle2, AlertTriangle, CloudOff } from "lucide-react";

export default function SyncIndicator() {
  const { isOnline, isSyncing, pendingCount, failedCount, status, lastSyncTime, mode, syncNow } = useSync();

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
  let label = "Online — Synced";
  let title = `Connected (${lastSyncLabel})`;

  if (!isOnline || status === "OFFLINE") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-rose-500/20 text-rose-100 border border-rose-400/30 rounded-full text-[11px] font-bold hover:bg-rose-500/30 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-rose-500 animate-pulse";
    icon = <WifiOff size={13} className="text-rose-300" />;
    label = pendingCount > 0
      ? `Offline — Changes Saved Locally (${pendingCount})`
      : "Offline — Changes Saved Locally";
    title = `Offline Mode — Changes saved locally (${lastSyncLabel})`;
  } else if (isSyncing || status === "SYNCING") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-amber-500/20 text-amber-100 border border-amber-400/30 rounded-full text-[11px] font-bold hover:bg-amber-500/30 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-amber-400 animate-ping";
    icon = <RefreshCw size={13} className="text-amber-300 animate-spin" />;
    label = "Synchronizing...";
    title = `Synchronizing with cloud (${lastSyncLabel})`;
  } else if (status === "SYNC_FAILED" || failedCount > 0) {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-red-500/25 text-red-100 border border-red-400/40 rounded-full text-[11px] font-bold hover:bg-red-500/35 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-red-400 animate-pulse";
    icon = <AlertTriangle size={13} className="text-red-300" />;
    label = "Sync Failed — Retry Required";
    title = `Sync failed (${failedCount} failed) — Click to open Sync Center (${lastSyncLabel})`;
  } else if (status === "PENDING" || pendingCount > 0) {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-amber-500/20 text-amber-100 border border-amber-400/30 rounded-full text-[11px] font-bold hover:bg-amber-500/30 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-amber-400";
    icon = <RefreshCw size={13} className="text-amber-300" />;
    label = `Pending Changes (${pendingCount})`;
    title = `${pendingCount} local changes queued for cloud sync (${lastSyncLabel})`;
  } else if (status === "SYNC_COMPLETED") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-emerald-500/25 text-emerald-100 border border-emerald-400/40 rounded-full text-[11px] font-bold hover:bg-emerald-500/35 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-emerald-400";
    icon = <CheckCircle2 size={13} className="text-emerald-300" />;
    label = "Online — Synced";
    title = `Sync complete (${lastSyncLabel})`;
  } else if (mode === "local-only") {
    wrapperClass =
      "flex items-center gap-1.5 px-3 py-1 bg-slate-500/25 text-slate-100 border border-white/25 rounded-full text-[11px] font-bold hover:bg-white/20 transition-all cursor-pointer shadow-sm";
    dotClass = "w-2 h-2 rounded-full bg-sky-300";
    icon = <CloudOff size={13} className="text-sky-200" />;
    label = "Local Only — Configure Hub";
    title = "Standalone offline DB active. Click to connect a Cloud Sync Hub URL.";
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
