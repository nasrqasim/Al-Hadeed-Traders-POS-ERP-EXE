"use client";

import { useState, useEffect } from "react";
import { 
  AlertCircle, 
  CheckCircle2, 
  Sparkles, 
  Clock, 
  ExternalLink, 
  ArrowRight,
  Boxes,
  Users,
  DollarSign,
  TrendingUp,
  PackageX
} from "lucide-react";
import Link from "next/link";

export default function DecisionSupport() {
  const [activeTab, setActiveTab] = useState("Alerts");
  const [data, setData] = useState<{
    alerts: any[];
    actions: any[];
    insights: any[];
    approvals: any[];
  }>({
    alerts: [],
    actions: [],
    insights: [],
    approvals: []
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchDecisions = async () => {
      try {
        const res = await fetch("/api/decision-support");
        const json = await res.json();
        if (json.ok && json.data) {
          setData(json.data);
        }
      } catch (e) {
        console.error("DecisionSupport fetch error:", e);
      } finally {
        setIsLoading(false);
      }
    };
    fetchDecisions();
  }, []);

  const tabs = [
    { label: "Alerts", count: data.alerts.length, icon: AlertCircle, color: "text-rose-600" },
    { label: "Actions", count: data.actions.length, icon: CheckCircle2, color: "text-blue-600" },
    { label: "Insights", count: data.insights.length, icon: Sparkles, color: "text-amber-500" },
    { label: "Approvals", count: data.approvals.length, icon: Clock, color: "text-purple-600" }
  ];

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-7 shadow-sm border border-slate-100 dark:border-slate-800 transition-all duration-300">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 rounded-2xl border border-amber-200/50 dark:border-amber-900/40">
            <Sparkles size={20} />
          </div>
          <div>
            <h2 className="text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
              Retail Decision Support & Stock Alerts
            </h2>
            <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
              Out of stock alerts, udhaar recovery & supplier reminders
            </p>
          </div>
        </div>
        <Link 
          href="/reports/inventory/low-stock" 
          className="flex items-center gap-1.5 text-xs font-bold text-maroon-800 dark:text-rose-400 hover:underline px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
        >
          <span>Low Stock Report</span>
          <ExternalLink size={13} />
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {tabs.map((tab) => (
          <button
            key={tab.label}
            onClick={() => setActiveTab(tab.label)}
            className={`px-4 py-2.5 rounded-2xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === tab.label 
                ? "bg-maroon-800 text-white shadow-md shadow-maroon-800/20" 
                : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/60"
            }`}
          >
            <tab.icon size={14} className={activeTab === tab.label ? "text-white" : tab.color} />
            <span>{tab.label}</span>
            {tab.count > 0 && (
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                activeTab === tab.label 
                  ? "bg-white/20 text-white" 
                  : "bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300"
              }`}>
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Contents */}
      <div className="space-y-3">
        {isLoading ? (
          <div className="py-12 text-center text-slate-400">
            <div className="w-6 h-6 border-2 border-maroon-800 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
            <p className="text-xs font-bold">Checking real-time alerts...</p>
          </div>
        ) : null}

        {/* 1. ALERTS TAB */}
        {!isLoading && activeTab === "Alerts" && (
          data.alerts.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.alerts.map((alert) => (
                <div 
                  key={alert.id} 
                  className={`p-4 rounded-2xl border transition-all ${
                    alert.priority === "CRITICAL"
                      ? "bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40"
                      : "bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${
                        alert.priority === "CRITICAL" 
                          ? "bg-rose-600 text-white" 
                          : "bg-amber-600 text-white"
                      }`}>
                        {alert.type}
                      </span>
                    </div>
                    {alert.actionHref && (
                      <Link 
                        href={alert.actionHref}
                        className="text-[11px] font-black text-maroon-800 dark:text-rose-400 hover:underline flex items-center gap-1"
                      >
                        {alert.actionLabel || "Resolve"} <ArrowRight size={11} />
                      </Link>
                    )}
                  </div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white mb-1">{alert.title}</h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{alert.description}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              <CheckCircle2 size={28} className="mx-auto mb-2 text-emerald-500 opacity-60" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">All Stock & Credit Limits Normal</p>
              <p className="text-[10px] text-slate-400">Koi bhi item out of stock nahi hai aur koi credit limit exceed nahi hui</p>
            </div>
          )
        )}

        {/* 2. ACTIONS TAB */}
        {!isLoading && activeTab === "Actions" && (
          data.actions.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.actions.map((act) => (
                <div key={act.id} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                        {act.type}
                      </span>
                      <span className="text-sm font-black text-slate-900 dark:text-white font-mono">{act.target}</span>
                    </div>
                    <h4 className="text-sm font-black text-slate-900 dark:text-white mb-1">{act.title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">{act.description}</p>
                  </div>
                  {act.actionHref && (
                    <Link 
                      href={act.actionHref}
                      className="self-end text-xs font-bold text-maroon-800 dark:text-rose-400 hover:underline flex items-center gap-1"
                    >
                      Enter Transaction <ArrowRight size={12} />
                    </Link>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              <CheckCircle2 size={28} className="mx-auto mb-2 text-emerald-500 opacity-60" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No Pending Urgent Tasks</p>
            </div>
          )
        )}

        {/* 3. INSIGHTS TAB */}
        {!isLoading && activeTab === "Insights" && (
          data.insights.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.insights.map((ins) => (
                <div key={ins.id} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60">
                  <div className="flex items-center justify-between mb-2">
                    <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                      {ins.type}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400">{ins.goal}</span>
                  </div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white mb-1">{ins.title}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{ins.description}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              <Sparkles size={28} className="mx-auto mb-2 opacity-40 text-amber-500" />
              <p className="text-xs font-bold">No performance anomalies detected</p>
            </div>
          )
        )}

        {/* 4. APPROVALS TAB */}
        {!isLoading && activeTab === "Approvals" && (
          data.approvals.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.approvals.map((app) => (
                <div key={app.id} className="p-4 rounded-2xl bg-purple-50/40 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900/40">
                  <div className="flex items-center justify-between mb-2">
                    <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-purple-200 text-purple-800 dark:bg-purple-900/60 dark:text-purple-300">
                      {app.type}
                    </span>
                    <span className="text-xs font-black text-purple-900 dark:text-purple-300 font-mono">{app.amount}</span>
                  </div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white mb-1">{app.title}</h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{app.description}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              <CheckCircle2 size={28} className="mx-auto mb-2 text-emerald-500 opacity-60" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No Pending Approvals</p>
              <p className="text-[10px] text-slate-400">All invoices and discounts are within authorized limits</p>
            </div>
          )
        )}
      </div>
    </div>
  );
}
