"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDownCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
  AlertTriangle,
} from "lucide-react";
import type { DesktopUpdateStatus } from "@/types/desktop";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "Latest release";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function UpdateNotification() {
  const [isDesktop, setIsDesktop] = useState(false);
  const [status, setStatus] = useState<DesktopUpdateStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const autoOpenedVersionRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bridge = typeof window !== "undefined" ? window.alhadidDesktop : undefined;
    if (!bridge?.isDesktop) return;

    setIsDesktop(true);
    let mounted = true;

    bridge.getUpdateStatus?.().then((initial) => {
      if (!mounted || !initial) return;
      setStatus(initial);
      if (initial.updateJustCompleted && !initial.availableVersion) {
        setOpen(true);
      }
    }).catch(() => {});

    const unsubscribe = bridge.onUpdateStatus?.((nextStatus) => {
      if (!mounted || !nextStatus) return;
      setStatus(nextStatus);

      const hasNew =
        (nextStatus.state === "update-available" || nextStatus.state === "update-downloaded") &&
        nextStatus.availableVersion &&
        nextStatus.dismissedVersion !== nextStatus.availableVersion;

      if (hasNew && autoOpenedVersionRef.current !== nextStatus.availableVersion) {
        autoOpenedVersionRef.current = nextStatus.availableVersion;
        setOpen(true);
      }
    });

    const handleOnline = () => {
      bridge.notifyNetworkOnline?.().catch(() => {});
    };
    window.addEventListener("online", handleOnline);

    return () => {
      mounted = false;
      unsubscribe?.();
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", onDocClick);
    }
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  if (!isDesktop || !status) return null;

  const hasAvailableUpdate =
    status.state === "update-available" ||
    status.state === "downloading" ||
    status.state === "verifying" ||
    status.state === "update-downloaded";

  const isDownloaded = status.state === "update-downloaded";
  const isDownloading = status.state === "downloading";
  const isVerifying = status.state === "verifying";
  const isChecking = status.state === "checking";

  const handleCheckNow = async () => {
    const bridge = window.alhadidDesktop;
    if (!bridge?.checkForUpdates || busyAction) return;
    setBusyAction(true);
    try {
      const res = await bridge.checkForUpdates({ showDialog: false });
      if (res?.state) setStatus(res.state);
      setOpen(true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleUpdateNow = async () => {
    const bridge = window.alhadidDesktop;
    if (!bridge || busyAction) return;
    setBusyAction(true);
    try {
      if (isDownloaded) {
        await bridge.installUpdateNow();
      } else {
        const res = await bridge.downloadUpdateNow();
        if (res?.state) setStatus(res.state);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemindLater = async () => {
    const bridge = window.alhadidDesktop;
    setOpen(false);
    if (bridge?.dismissUpdate && status.availableVersion) {
      const res = await bridge.dismissUpdate(status.availableVersion);
      if (res?.state) setStatus(res.state);
    }
  };

  return (
    <div ref={containerRef} className="relative flex items-center" data-testid="navbar-update-notification">
      {hasAvailableUpdate ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          data-testid="update-available-pill"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-bold bg-amber-400 text-slate-950 hover:bg-amber-300 shadow-sm transition-all cursor-pointer"
          title={`New Update Available: v${status.availableVersion}`}
        >
          {isDownloading ? (
            <>
              <Download size={13} className="animate-bounce" />
              <span>Updating {status.progress?.percent ?? 0}%</span>
            </>
          ) : isVerifying ? (
            <>
              <ShieldCheck size={13} className="animate-pulse" />
              <span>Verifying...</span>
            </>
          ) : isDownloaded ? (
            <>
              <Sparkles size={13} />
              <span>Restart to Update v{status.downloadedVersion}</span>
            </>
          ) : (
            <>
              <ArrowDownCircle size={13} className="animate-pulse" />
              <span>New Update Available v{status.availableVersion}</span>
            </>
          )}
        </button>
      ) : status.state === "error" ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          data-testid="update-error-pill"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-white/10 text-amber-200 hover:bg-white/20 border border-amber-300/30 transition-all cursor-pointer"
          title="Software update status & version"
        >
          <AlertTriangle size={12} />
          <span>v{status.currentVersion}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          data-testid="update-version-pill"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/10 text-white/90 hover:bg-white/20 border border-white/15 transition-all cursor-pointer"
          title={`Desktop ERP v${status.currentVersion} — Click to check for updates`}
        >
          <CheckCircle2 size={12} className="text-emerald-300" />
          <span>v{status.currentVersion}</span>
        </button>
      )}

      {open && (
        <div
          data-testid="update-popover"
          className="absolute right-0 sm:left-0 top-full mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl z-50 text-slate-900 dark:text-slate-100 p-4"
        >
          <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              {hasAvailableUpdate ? (
                <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                  <Sparkles size={16} />
                </div>
              ) : (
                <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
                  <CheckCircle2 size={16} />
                </div>
              )}
              <div>
                <h3 className="text-sm font-black tracking-tight">
                  {hasAvailableUpdate ? "New Update Available" : "Al Hadeed Traders ERP"}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {hasAvailableUpdate
                    ? "A new version of Al Hadeed Traders Software is available."
                    : isChecking
                    ? "Checking release server..."
                    : "Automatic Desktop Software Updater"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close update notification"
            >
              <X size={15} />
            </button>
          </div>

          <div className="mt-3 space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-800/70 rounded-lg p-2.5 border border-slate-200/70 dark:border-slate-700">
              <div>
                <p className="text-[10px] uppercase font-bold text-slate-400">Current Version</p>
                <p className="font-black text-slate-800 dark:text-slate-100">v{status.currentVersion}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase font-bold text-slate-400">Latest Version</p>
                <p className="font-black text-emerald-700 dark:text-emerald-400">
                  v{status.availableVersion || status.currentVersion}
                </p>
              </div>
              {status.releaseDate && (
                <div className="col-span-2 pt-1 border-t border-slate-200/60 dark:border-slate-700 flex justify-between">
                  <span className="text-slate-500">Release Date:</span>
                  <span className="font-semibold">{formatDate(status.releaseDate)}</span>
                </div>
              )}
            </div>

            {status.updateJustCompleted && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
                <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                <div>
                  <p className="font-bold">
                    Successfully updated from v{status.updateJustCompleted.fromVersion} to v{status.updateJustCompleted.toVersion}
                  </p>
                  <p className="text-[11px] opacity-85">All local offline records and sync queues preserved intact.</p>
                </div>
              </div>
            )}

            {hasAvailableUpdate && status.shortReleaseNotes && (
              <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800">
                <p className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">Short Release Notes</p>
                <p className="text-xs text-slate-800 dark:text-slate-200 mt-0.5">{status.shortReleaseNotes}</p>
              </div>
            )}

            {isDownloading && (
              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span>Downloading Verified Installer...</span>
                  <span>{status.progress?.percent ?? 0}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-200"
                    style={{ width: `${status.progress?.percent ?? 0}%` }}
                  />
                </div>
                <p className="text-[10px] text-slate-500 flex justify-between">
                  <span>
                    {formatBytes(status.progress?.transferred || 0)} / {formatBytes(status.progress?.total || 0)}
                  </span>
                  <span>{formatBytes(status.progress?.bytesPerSecond || 0)}/s</span>
                </p>
              </div>
            )}

            {isVerifying && (
              <div className="p-2 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-xs font-semibold flex items-center gap-2">
                <ShieldCheck size={14} className="animate-pulse" />
                <span>Verifying SHA-256 checksum & package integrity...</span>
              </div>
            )}

            {status.state === "error" && status.error && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-900 text-[11px]">
                <p className="font-bold">Update check/verification notice</p>
                <p className="mt-0.5 break-words">{status.error}</p>
              </div>
            )}

            {showDetails && (
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] space-y-1.5">
                {status.releaseNotes && (
                  <div>
                    <p className="font-bold text-slate-600 dark:text-slate-300">Release Details:</p>
                    <p className="whitespace-pre-wrap text-slate-600 dark:text-slate-400 mt-0.5">{status.releaseNotes}</p>
                  </div>
                )}
                <div className="pt-1 border-t border-slate-200 dark:border-slate-700 space-y-0.5 text-[10px] text-slate-500 font-mono">
                  {status.expectedSha256 && <p className="truncate">Expected SHA-256: {status.expectedSha256}</p>}
                  {status.verifiedSha256 && <p className="truncate text-emerald-700">Verified SHA-256: {status.verifiedSha256}</p>}
                  <p>Last Checked: {status.lastCheckedAt ? formatDate(status.lastCheckedAt) : "Not yet checked"}</p>
                  <p className="text-emerald-700 dark:text-emerald-400 font-sans font-semibold pt-0.5">
                    Protected Data: AppData local-db & pending sync queue backed up automatically before upgrade.
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowDetails((d) => !d)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 dark:text-slate-300"
              >
                {showDetails ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                <span>View Details</span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                {hasAvailableUpdate ? (
                  <>
                    {!status.mandatory && !isDownloading && !isVerifying && (
                      <button
                        type="button"
                        onClick={handleRemindLater}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Remind Me Later
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyAction || isDownloading || isVerifying}
                      onClick={handleUpdateNow}
                      data-testid="update-now-btn"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 shadow-sm cursor-pointer"
                    >
                      {isDownloaded ? <RotateCcw size={13} /> : <Download size={13} />}
                      <span>{isDownloaded ? "Restart & Install Now" : "Update Now"}</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction || isChecking}
                    onClick={handleCheckNow}
                    data-testid="check-updates-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-maroon-800 text-white hover:bg-maroon-900 disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw size={12} className={isChecking ? "animate-spin" : ""} />
                    <span>{isChecking ? "Checking..." : "Check for Updates"}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default UpdateNotification;
