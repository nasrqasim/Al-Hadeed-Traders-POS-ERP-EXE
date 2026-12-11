"use client";

import { useState, useEffect } from "react";
import { 
  Activity, 
  ExternalLink, 
  Package, 
  ShoppingCart, 
  User, 
  Shield, 
  Clock, 
  Database,
  Trash2,
  Receipt,
  ArrowUpRight,
  ArrowDownRight,
  TrendingDown,
  Circle
} from "lucide-react";
import Link from "next/link";

export default function ActivityFeed() {
  const [activeTab, setActiveTab] = useState("Transactions");
  const [transactions, setTransactions] = useState<any[]>([]);
  const [activeUsers, setActiveUsers] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const tabs = ["Transactions", "Active Users"];

  const fetchActivity = async () => {
    try {
      const res = await fetch("/api/activity-feed");
      const json = await res.json();
      if (json.ok && json.data) {
        setTransactions(json.data.transactions || []);
        setActiveUsers(json.data.activeUsers || []);
      }
    } catch (e) {
      console.error("ActivityFeed error:", e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchActivity();
    const interval = setInterval(fetchActivity, 30000); // 30s auto-refresh
    return () => clearInterval(interval);
  }, []);

  const onlineCount = activeUsers.filter((u) => u.status === "online").length;
  const offlineCount = activeUsers.filter((u) => u.status === "offline").length;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 lg:p-8 shadow-sm border border-slate-100 dark:border-slate-800 h-full flex flex-col transition-all duration-300">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="p-2 bg-maroon-50 dark:bg-maroon-900/30 text-maroon-800 dark:text-maroon-400 rounded-lg">
              <Activity size={18} />
            </div>
            <h2 className="text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight">
              Live Activity & Audit Feed
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Real-time sales, purchases, cash entries & deleted audit trail
          </p>
        </div>
        <Link 
          href="/reports/financial/ledger" 
          className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-maroon-800 transition-colors border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          View Ledgers
          <ExternalLink size={12} />
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-slate-50 dark:bg-slate-800/50 rounded-2xl mb-6">
        {tabs.map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`flex-1 py-2.5 rounded-xl text-[10px] uppercase tracking-widest font-black transition-all cursor-pointer ${
              activeTab === tab 
                ? "bg-maroon-800 text-white shadow-md" 
                : "text-slate-400 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            {tab === "Transactions" ? `Transactions (${transactions.length})` : `Active Users (${onlineCount} Online)`}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar space-y-3">
        {isLoading && (
          <div className="py-8 text-center text-slate-400">
            <div className="w-5 h-5 border-2 border-maroon-800 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
            <p className="text-xs">Loading live activities...</p>
          </div>
        )}

        {/* 1. TRANSACTIONS & DELETED ENTRIES TAB */}
        {!isLoading && activeTab === "Transactions" && (
          transactions.length > 0 ? (
            transactions.map((item, idx) => (
              <div 
                key={item.id || idx} 
                className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                  item.isDeleted 
                    ? "bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50" 
                    : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className={`p-2.5 rounded-xl shrink-0 ${
                    item.isDeleted
                      ? "bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300"
                      : item.amountFormatted?.startsWith("+")
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                      : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}>
                    {item.isDeleted ? (
                      <Trash2 size={16} />
                    ) : item.type.includes("Sale") ? (
                      <ShoppingCart size={16} />
                    ) : item.type.includes("Purchase") ? (
                      <Package size={16} />
                    ) : (
                      <Receipt size={16} />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className={`text-xs font-black ${item.isDeleted ? "text-rose-700 dark:text-rose-300" : "text-slate-900 dark:text-white"}`}>
                        {item.type}
                      </p>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                        #{item.voucherNo}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {item.party}
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <p className={`text-xs font-black font-mono ${
                    item.isDeleted 
                      ? "text-rose-600 line-through" 
                      : item.amountFormatted?.startsWith("+") 
                      ? "text-emerald-600 dark:text-emerald-400" 
                      : "text-slate-800 dark:text-slate-200"
                  }`}>
                    {item.amountFormatted}
                  </p>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 flex items-center justify-end gap-1 mt-0.5">
                    <Clock size={10} /> {new Date(item.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            ))
          ) : (
            <div className="py-8 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              <Activity size={24} className="mx-auto mb-2 opacity-40" />
              <p className="text-xs font-bold">No recent activities</p>
            </div>
          )
        )}

        {/* 2. ACTIVE USERS TAB */}
        {!isLoading && activeTab === "Active Users" && (
          <div className="space-y-5">
            <div className="flex justify-around p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
              <div className="text-center">
                <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{onlineCount}</p>
                <p className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Online Now</p>
              </div>
              <div className="w-px bg-slate-200 dark:bg-slate-700"></div>
              <div className="text-center">
                <p className="text-2xl font-black text-slate-400">{offlineCount}</p>
                <p className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Offline</p>
              </div>
            </div>

            <div className="space-y-2">
              {activeUsers.map((user, idx) => (
                <div 
                  key={user.id || idx} 
                  className="flex items-center justify-between p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <div className="w-10 h-10 rounded-2xl bg-maroon-800 text-white flex items-center justify-center font-black text-xs shadow-sm">
                        {user.initials}
                      </div>
                      <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-slate-900 ${
                        user.status === "online" ? "bg-emerald-500 animate-pulse" : "bg-slate-300 dark:bg-slate-600"
                      }`}></span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-black text-slate-900 dark:text-white leading-tight">
                          {user.name}
                        </p>
                        <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider ${
                          user.status === "online" 
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" 
                            : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        }`}>
                          {user.status === "online" ? "Active Now" : "Offline"}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 uppercase tracking-wider font-bold mt-0.5">
                        Role: {user.role}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-300">{user.lastActive}</p>
                    <p className="text-[10px] text-slate-400 flex items-center justify-end gap-1 mt-0.5">
                      <Clock size={10} /> Login: {user.loginTime}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
