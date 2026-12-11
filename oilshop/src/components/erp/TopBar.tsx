"use client";

import { 
  Bell, 
  Search, 
  Moon, 
  Sun, 
  HelpCircle, 
  RefreshCw, 
  LogOut,
  Menu
} from "lucide-react";
import { signOut } from "next-auth/react";
import { useState, useEffect } from "react";
import WidgetVisibilityPanel, { WidgetKey } from "@/components/dashboard/WidgetVisibilityPanel";
import ReorderNotificationBell from "@/components/erp/ReorderNotificationBell";
import SyncIndicator from "@/components/layout/SyncIndicator";
import UpdateNotification from "@/components/layout/UpdateNotification";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";
import { useSync } from "@/components/providers/OfflineSyncProvider";

interface TopBarProps {
  title: string;
  onSearchClick?: () => void;
  onToggleNav?: () => void;
  widgetVisibility?: Record<WidgetKey, boolean>;
  onWidgetToggle?: (key: WidgetKey) => void;
  user: {
    name: string;
    role: string;
    oilshop?: string;
  };
}

export default function TopBar({ 
  title, 
  user, 
  onSearchClick, 
  onToggleNav, 
  widgetVisibility, 
  onWidgetToggle 
}: TopBarProps) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { refreshFromCloud, isSyncing } = useSync();

  const handleCloudRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await refreshFromCloud();
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    const savedTheme = localStorage.getItem("theme") as "light" | "dark" | null;
    if (savedTheme) setTheme(savedTheme);
    
    const handleThemeChange = (e: any) => {
      setTheme(e.detail);
    };
    window.addEventListener("theme-changed", handleThemeChange as any);
    return () => window.removeEventListener("theme-changed", handleThemeChange as any);
  }, []);

  const toggleTheme = () => {
    window.dispatchEvent(new CustomEvent("toggle-theme"));
  };

  return (
    <header className="sticky top-0 h-16 bg-gradient-to-r from-maroon-900 to-maroon-800 dark:from-[#4A0E17] dark:to-[#7F1D1D] border-b border-maroon-700/50 dark:border-[#334155] px-3 sm:px-6 flex items-center justify-between z-40 shadow-lg shadow-maroon-900/10">
      <div className="flex items-center gap-2 sm:gap-4 min-w-0">
        {/* Mobile Hamburger Menu Toggle */}
        <button
          type="button"
          onClick={onToggleNav}
          className="lg:hidden p-2 text-white hover:bg-white/10 rounded-lg transition-all focus:outline-none focus:ring-2 focus:ring-white/20"
          aria-label="Toggle navigation menu"
        >
          <Menu size={22} />
        </button>

        <h1 className="text-sm sm:text-base lg:text-xl font-black text-white tracking-tighter uppercase truncate">
          AL HADEED TRADERS
        </h1>
        
        <div className="hidden sm:flex items-center gap-2">
          <SyncIndicator />
          <UpdateNotification />
          <InstallAppButton variant="header" />
        </div>
      </div>

      <div className="flex items-center gap-1 sm:gap-3">
        <div className="flex items-center gap-1 sm:border-r border-white/10 sm:pr-3 sm:mr-3">
          <button 
            onClick={onSearchClick}
            className="p-1.5 sm:p-2 text-maroon-200 hover:bg-white/10 rounded-lg transition-all"
            title="Search (Ctrl+K)"
          >
            <Search size={18} />
          </button>
          <button 
            onClick={toggleTheme}
            className="p-1.5 sm:p-2 text-maroon-200 hover:bg-white/10 rounded-lg transition-all"
            title="Toggle Theme"
          >
            {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <button 
            onClick={handleCloudRefresh}
            data-testid="topbar-refresh-btn"
            disabled={isRefreshing}
            className="p-1.5 sm:p-2 text-maroon-200 hover:bg-white/10 rounded-lg transition-all disabled:opacity-60"
            title="Sync with Cloud & Refresh Data"
          >
            <RefreshCw size={18} className={(isRefreshing || isSyncing) ? "animate-spin" : ""} />
          </button>
          <ReorderNotificationBell />
          {/* Widget Visibility — only shown on dashboard */}
          {widgetVisibility && onWidgetToggle ? (
            <div className="hidden sm:block">
              <WidgetVisibilityPanel visibility={widgetVisibility} onToggle={onWidgetToggle} />
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2 sm:gap-3 pl-1 sm:pl-3 sm:border-l border-white/10">
          <div className="hidden md:block text-right">
            <p className="text-xs font-black text-white leading-none tracking-tight">{user.name}</p>
            <p className="text-[10px] text-maroon-200 mt-1 uppercase font-bold tracking-widest">{user.oilshop || "Al Hadeed Traders"} • {user.role}</p>
          </div>
          <button 
            onClick={() => signOut()}
            className="flex items-center gap-1 sm:gap-2 px-2.5 sm:px-4 py-1.5 text-[11px] sm:text-xs font-black uppercase tracking-wider sm:tracking-widest text-white bg-maroon-700/50 border border-maroon-600 hover:bg-maroon-700 transition-all rounded-xl"
            title="Sign out"
          >
            <LogOut size={13} />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
}
