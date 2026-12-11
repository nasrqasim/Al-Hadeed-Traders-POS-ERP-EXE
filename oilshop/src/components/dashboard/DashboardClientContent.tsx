"use client";

import { useState, useEffect } from "react";
import DashboardHero from "@/components/dashboard/DashboardHero";
import StatsCards from "@/components/dashboard/StatsCards";
import ActivityFeed from "@/components/dashboard/ActivityFeed";
import QuickActions from "@/components/dashboard/QuickActions";
import QuickReports from "@/components/dashboard/QuickReports";
import FinancialHealth from "@/components/dashboard/FinancialHealth";
import SalesIntelligence from "@/components/dashboard/SalesIntelligence";
import InventoryIntelligence from "@/components/dashboard/InventoryIntelligence";
import CashFlowManagement from "@/components/dashboard/CashFlowManagement";
import DecisionSupport from "@/components/dashboard/DecisionSupport";
import { WIDGET_KEYS, WidgetKey } from "@/components/dashboard/WidgetVisibilityPanel";
import WebsiteSnapshot from "@/components/dashboard/WebsiteSnapshot";

const DEFAULT_VISIBILITY: Record<WidgetKey, boolean> = {
  executiveSummary: true,
  kpiCards: true,
  financialHealth: true,
  salesIntelligence: true,
  inventoryIntelligence: true,
  cashFlow: true,
  decisionSupport: true,
  activityFeed: true,
};

const STORAGE_KEY = "dashboard-widget-visibility";

interface DashboardClientContentProps {
  userName: string;
  userRole?: string;
}

export default function DashboardClientContent({ userName, userRole }: DashboardClientContentProps) {
  const [visibility, setVisibility] = useState<Record<WidgetKey, boolean>>(DEFAULT_VISIBILITY);
  const [remoteRefreshNonce, setRemoteRefreshNonce] = useState(0);
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  });

  const handlePrevDay = () => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() - 1);
    setSelectedDate(d.toISOString().split("T")[0]);
  };

  const handleNextDay = () => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + 1);
    setSelectedDate(d.toISOString().split("T")[0]);
  };

  useEffect(() => {
    // Load from localStorage on mount
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setVisibility(JSON.parse(saved));
    } catch {}

    // Listen for visibility changes from ERPLayout → TopBar → Panel
    const handler = (e: any) => {
      if (e.detail) setVisibility(e.detail);
    };
    window.addEventListener("widget-visibility-changed", handler);
    const onRemoteUpdate = () => setRemoteRefreshNonce((n) => n + 1);
    window.addEventListener("erp-remote-data-updated", onRemoteUpdate);
    return () => {
      window.removeEventListener("widget-visibility-changed", handler);
      window.removeEventListener("erp-remote-data-updated", onRemoteUpdate);
    };
  }, []);

  const show = (key: WidgetKey) => visibility[key];
  
  const r = (userRole || "").toLowerCase().replace(/\s+/g, "");
  const isSalesUser = r === "salesuser" || r === "sales_user";

  if (isSalesUser) {
    return (
      <div className="space-y-8 pb-12">
        {/* Hero always visible */}
        <DashboardHero userName={userName} selectedDate={selectedDate} />

        {/* Daily Report Date Selector */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-sm font-black text-slate-800 dark:text-white uppercase tracking-wider">Trouble Shooting Report</span>
          </div>
          <div className="flex items-center gap-3">
            <button 
              onClick={handlePrevDay}
              className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-black text-slate-600 dark:text-slate-300 transition-colors"
            >
              &lt;&lt;
            </button>
            <input 
              type="date"
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              className="px-4 py-2 border border-slate-200 dark:border-slate-800 dark:bg-slate-950 rounded-xl text-sm font-bold focus:outline-none dark:text-white"
            />
            <button 
              onClick={handleNextDay}
              className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-black text-slate-600 dark:text-slate-300 transition-colors"
            >
              &gt;&gt;
            </button>
          </div>
        </div>

        {/* Stats Cards (KPI Cards) - always visible for Troubleshooting report on sales user dashboard */}
        <StatsCards selectedDate={selectedDate} />

        {/* Footer */}
        <footer className="flex items-center justify-between px-4 py-6 border-t border-slate-200 dark:border-slate-800 no-print">
          <p className="text-sm font-medium text-slate-400 dark:text-slate-500">
            Financial Year:{" "}
            <span className="text-slate-600 dark:text-slate-300 font-bold">Jan 1, 2025 - Jan 1, 2027</span>
          </p>
        </footer>

        {/* Hidden for screen, shown for print/PDF export */}
        <WebsiteSnapshot />
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Hero always visible */}
      <DashboardHero userName={userName} selectedDate={selectedDate} />

      {/* Daily Report Date Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-2">
          <span className="text-sm font-black text-slate-800 dark:text-white uppercase tracking-wider">Trouble Shooting Report</span>
        </div>
        <div className="flex items-center gap-3">
          <button 
            onClick={handlePrevDay}
            className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-black text-slate-600 dark:text-slate-300 transition-colors"
          >
            &lt;&lt;
          </button>
          <input 
            type="date"
            value={selectedDate}
            onChange={e => setSelectedDate(e.target.value)}
            className="px-4 py-2 border border-slate-200 dark:border-slate-800 dark:bg-slate-950 rounded-xl text-sm font-bold focus:outline-none dark:text-white"
          />
          <button 
            onClick={handleNextDay}
            className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-black text-slate-600 dark:text-slate-300 transition-colors"
          >
            &gt;&gt;
          </button>
        </div>
      </div>

      {/* Stats Cards — executiveSummary */}
      {show("kpiCards") && <StatsCards selectedDate={selectedDate} />}

      {/* Activity Feed + Quick Actions — activityFeed */}
      {show("activityFeed") && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2">
            <ActivityFeed key={`af-${remoteRefreshNonce}`} />
          </div>
          <div>
            <QuickActions />
          </div>
        </div>
      )}

      {/* Quick Reports */}
      {show("executiveSummary") && <QuickReports key={`qr-${remoteRefreshNonce}`} />}

      {/* Financial Health + Sales Intelligence */}
      {(show("financialHealth") || show("salesIntelligence")) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {show("financialHealth") && <FinancialHealth key={`fh-${remoteRefreshNonce}`} />}
          {show("salesIntelligence") && <SalesIntelligence key={`si-${remoteRefreshNonce}`} />}
        </div>
      )}

      {/* Inventory Intelligence + Cash Flow */}
      {(show("inventoryIntelligence") || show("cashFlow")) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {show("inventoryIntelligence") && <InventoryIntelligence key={`ii-${remoteRefreshNonce}`} />}
          {show("cashFlow") && <CashFlowManagement key={`cf-${remoteRefreshNonce}`} />}
        </div>
      )}

      {/* Decision Support */}
      {show("decisionSupport") && (
        <div className="w-full">
          <DecisionSupport key={`ds-${remoteRefreshNonce}`} />
        </div>
      )}

      {/* Footer */}
      <footer className="flex items-center justify-between px-4 py-6 border-t border-slate-200 dark:border-slate-800 no-print">
        <p className="text-sm font-medium text-slate-400 dark:text-slate-500">
          Financial Year:{" "}
          <span className="text-slate-600 dark:text-slate-300 font-bold">Jan 1, 2025 - Jan 1, 2027</span>
        </p>
      </footer>

      {/* Hidden for screen, shown for print/PDF export */}
      <WebsiteSnapshot />
    </div>
  );
}
