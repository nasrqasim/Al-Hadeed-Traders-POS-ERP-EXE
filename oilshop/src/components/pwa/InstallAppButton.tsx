"use client";

import { useEffect, useState } from "react";
import { Download, Monitor, Smartphone, Share2, PlusSquare, CheckCircle2, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface InstallAppButtonProps {
  variant?: "header" | "sidebar" | "card" | "banner";
  className?: string;
}

export function InstallAppButton({ variant = "header", className = "" }: InstallAppButtonProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [showDesktopModal, setShowDesktopModal] = useState(false);

  useEffect(() => {
    // 1. Check if already installed in standalone mode
    const checkInstalled = () => {
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as any).standalone === true ||
        document.referrer.includes("android-app://");
      setIsInstalled(isStandalone);
    };

    checkInstalled();

    // 2. Detect iOS
    const ua = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(ua) && !(window as any).MSStream;
    setIsIOS(isIOSDevice);

    // 3. Listen for beforeinstallprompt event (Chrome, Edge, Android)
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    // 4. Listen for appinstalled event
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowIOSModal(false);
      setShowDesktopModal(false);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (isInstalled) return;

    if (deferredPrompt) {
      // Native PWA prompt for Chrome, Edge, Android
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setIsInstalled(true);
        }
        setDeferredPrompt(null);
      } catch (err) {
        console.warn("Installation prompt error:", err);
      }
    } else if (isIOS) {
      // iOS Safari manual instructions
      setShowIOSModal(true);
    } else {
      // Desktop fallback instructions (address bar install icon)
      setShowDesktopModal(true);
    }
  };

  // If already installed and not in card variant, hide it
  if (isInstalled && variant !== "card") {
    return null;
  }

  // Already installed in Card view
  if (isInstalled && variant === "card") {
    return (
      <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
            <CheckCircle2 size={22} />
          </div>
          <div>
            <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">Al Hadeed Traders App Installed</h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Running as standalone desktop/mobile application with full offline local storage.
            </p>
          </div>
        </div>
        <span className="px-3 py-1 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 rounded-full text-xs font-bold">
          Installed
        </span>
      </div>
    );
  }

  return (
    <>
      {/* 1. HEADER VARIANT */}
      {variant === "header" && (
        <button
          onClick={handleInstallClick}
          className={`flex items-center gap-2 px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-md shadow-amber-500/20 transition-all hover:scale-[1.02] active:scale-[0.98] ${className}`}
          title="Install Al Hadeed Traders App on Windows PC / Laptop / Mobile"
        >
          <Download size={14} className="animate-bounce" />
          <span className="hidden sm:inline">Install App</span>
        </button>
      )}

      {/* 2. SIDEBAR VARIANT */}
      {variant === "sidebar" && (
        <div className="px-3 py-2">
          <button
            onClick={handleInstallClick}
            className={`w-full flex items-center justify-between px-3 py-2.5 bg-gradient-to-r from-amber-500/20 to-amber-600/10 hover:from-amber-500/30 hover:to-amber-600/20 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-black transition-all ${className}`}
            title="Install Al Hadeed Traders App"
          >
            <div className="flex items-center gap-2.5">
              <Download size={16} className="text-amber-400 shrink-0" />
              <span>Install Al Hadeed App</span>
            </div>
            <span className="text-[10px] px-1.5 py-0.5 bg-amber-400 text-slate-950 font-black rounded uppercase">
              PWA
            </span>
          </button>
        </div>
      )}

      {/* 3. CARD VARIANT (For Settings & Sync Status) */}
      {variant === "card" && (
        <div className={`p-5 rounded-2xl bg-gradient-to-br from-slate-900 to-maroon-950/40 border border-amber-500/30 shadow-lg ${className}`}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                <Download size={24} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-black text-white uppercase tracking-tight">
                    Install Al Hadeed Traders App
                  </h4>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-slate-950 uppercase">
                    Offline Ready
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1 max-w-xl leading-relaxed">
                  Install on your Windows PC, Laptop, Android phone or iPad/iPhone. Works 100% offline without internet connection, with automatic background cloud sync when online.
                </p>
                <div className="flex items-center gap-4 mt-2 text-[11px] text-slate-400 font-bold">
                  <span className="flex items-center gap-1">
                    <Monitor size={12} className="text-amber-400" /> Windows & Mac
                  </span>
                  <span className="flex items-center gap-1">
                    <Smartphone size={12} className="text-amber-400" /> Android & iPhone
                  </span>
                </div>
              </div>
            </div>

            <button
              onClick={handleInstallClick}
              className="px-6 py-3 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 rounded-xl font-black text-xs uppercase tracking-widest shadow-lg shadow-amber-500/25 transition-all hover:scale-[1.02] active:scale-[0.98] shrink-0"
            >
              Install Al Hadeed Traders App
            </button>
          </div>
        </div>
      )}

      {/* 4. BANNER VARIANT */}
      {variant === "banner" && (
        <div className="w-full bg-amber-500 text-slate-950 px-4 py-2 flex items-center justify-between text-xs font-bold">
          <div className="flex items-center gap-2">
            <Download size={14} />
            <span>Install Al Hadeed Traders for 100% offline access on this device</span>
          </div>
          <button
            onClick={handleInstallClick}
            className="px-3 py-1 bg-slate-950 text-white rounded-lg text-xs font-black uppercase tracking-wider hover:bg-slate-800 transition-all"
          >
            Install Now
          </button>
        </div>
      )}

      {/* iOS INSTALLATION MODAL */}
      {showIOSModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                  <Smartphone size={18} />
                </div>
                <h3 className="text-base font-black text-white">Install on iPhone / iPad</h3>
              </div>
              <button
                onClick={() => setShowIOSModal(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-slate-300">
              Apple iOS requires adding the app through Safari. Follow these 3 simple steps:
            </p>

            <div className="space-y-3 bg-slate-950/60 p-4 rounded-2xl border border-slate-800/80">
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-maroon-800 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                  1
                </div>
                <p className="text-xs text-slate-200">
                  Tap the <strong className="text-amber-400 flex inline-flex items-center gap-1"><Share2 size={12} /> Share</strong> button in the Safari navigation bar at the bottom.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-maroon-800 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                  2
                </div>
                <p className="text-xs text-slate-200">
                  Scroll down the share sheet and tap <strong className="text-amber-400 flex inline-flex items-center gap-1"><PlusSquare size={12} /> Add to Home Screen</strong>.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-maroon-800 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                  3
                </div>
                <p className="text-xs text-slate-200">
                  Tap <strong className="text-amber-400">Add</strong> in the top-right corner to place the app on your home screen.
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowIOSModal(false)}
              className="w-full py-2.5 bg-maroon-800 hover:bg-maroon-900 text-white rounded-xl text-xs font-bold transition-all"
            >
              Got It
            </button>
          </div>
        </div>
      )}

      {/* DESKTOP BROWSER INSTRUCTIONS MODAL */}
      {showDesktopModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                  <Monitor size={18} />
                </div>
                <h3 className="text-base font-black text-white">Install on Windows / Mac</h3>
              </div>
              <button
                onClick={() => setShowDesktopModal(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-slate-300">
              You can install Al Hadeed Traders directly from your browser:
            </p>

            <div className="space-y-3 bg-slate-950/60 p-4 rounded-2xl border border-slate-800/80">
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-maroon-800 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                  1
                </div>
                <p className="text-xs text-slate-200">
                  In <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>, look at the right side of the address bar at the top of your screen.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-maroon-800 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                  2
                </div>
                <p className="text-xs text-slate-200">
                  Click the <strong className="text-amber-400 flex inline-flex items-center gap-1"><Download size={12} /> Install app</strong> icon (or computer screen icon with arrow).
                </p>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-maroon-800 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                  3
                </div>
                <p className="text-xs text-slate-200">
                  Click <strong>Install</strong>. Al Hadeed Traders will open in its own clean window and add a shortcut to your desktop & Start Menu!
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowDesktopModal(false)}
              className="w-full py-2.5 bg-maroon-800 hover:bg-maroon-900 text-white rounded-xl text-xs font-bold transition-all"
            >
              Understood
            </button>
          </div>
        </div>
      )}
    </>
  );
}
