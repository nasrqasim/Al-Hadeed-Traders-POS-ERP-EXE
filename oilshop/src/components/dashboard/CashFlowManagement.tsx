"use client";

import { useState, useEffect } from "react";
import { Banknote, ExternalLink, ArrowUpRight, ArrowDownLeft, TrendingUp, ArrowRightLeft, Calendar, Users, Truck } from "lucide-react";
import Link from "next/link";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, BarChart, Bar, Legend } from 'recharts';

export default function CashFlowManagement() {
  const [activeTab, setActiveTab] = useState("Flow");
  const [flowData, setFlowData] = useState<any[]>([]);
  const [payablesData, setPayablesData] = useState<any[]>([]);
  const [receivablesData, setReceivablesData] = useState<any[]>([]);
  const [totals, setTotals] = useState({ inflow: 0, outflow: 0, net: 0 });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [dashRes, partiesRes] = await Promise.all([
          fetch("/api/dashboard"),
          fetch("/api/parties")
        ]);
        const [dashJson, partiesJson] = await Promise.all([
          dashRes.json(),
          partiesRes.json()
        ]);

        if (dashJson.ok && Array.isArray(dashJson.data.flowData)) {
          setFlowData(dashJson.data.flowData);
          const totalIn = dashJson.data.flowData.reduce((s: number, d: any) => s + (Number(d.inflow) || 0), 0);
          const totalOut = dashJson.data.flowData.reduce((s: number, d: any) => s + (Number(d.outflow) || 0), 0);
          setTotals({ inflow: totalIn, outflow: totalOut, net: totalIn - totalOut });
        }

        if (partiesJson.ok && Array.isArray(partiesJson.data)) {
          const parties = partiesJson.data;

          // Top Supplier Payables
          const payables = parties
            .filter((p: any) => p.type === "Vendor" && (Number(p.balance) || 0) > 0)
            .sort((a: any, b: any) => (Number(b.balance) || 0) - (Number(a.balance) || 0))
            .slice(0, 6)
            .map((v: any) => ({
              name: v.name || v.companyName,
              amount: `Rs. ${Math.round(v.balance).toLocaleString()}`,
              due: Number(v.balance) > 100000 ? "High Priority" : "Standard",
              urgency: Number(v.balance) > 100000 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"
            }));
          setPayablesData(payables);

          // Top Customer Receivables (exclude walk-in)
          const receivables = parties
            .filter((p: any) => {
              if (p.type !== "Customer") return false;
              const n = (p.name || p.companyName || "").toLowerCase();
              return !n.includes("walk-in") && !n.includes("walking") && (Number(p.balance) || 0) > 0;
            })
            .sort((a: any, b: any) => (Number(b.balance) || 0) - (Number(a.balance) || 0))
            .slice(0, 6)
            .map((c: any) => ({
              name: c.name || c.companyName,
              amount: `Rs. ${Math.round(c.balance).toLocaleString()}`,
              due: Number(c.balance) > 50000 ? "Follow-up" : "Current",
              urgency: Number(c.balance) > 50000 ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"
            }));
          setReceivablesData(receivables);
        }
      } catch (e) {
        console.error("CashFlowManagement error:", e);
      }
    };
    fetchData();
  }, []);

  const tabs = [
    { id: "Flow", icon: ArrowRightLeft, label: "Cash Flow" },
    { id: "Payables", icon: ArrowUpRight, label: `Payables (${payablesData.length})` },
    { id: "Receivables", icon: ArrowDownLeft, label: `Receivables (${receivablesData.length})` },
    { id: "Forecast", icon: TrendingUp, label: "30-Day Forecast" }
  ];

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 lg:p-8 shadow-sm border border-slate-100 dark:border-slate-800 h-full flex flex-col transition-all duration-300">
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="p-2 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-400 rounded-lg">
              <Banknote size={18} />
            </div>
            <h2 className="text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight">Cash Flow Management</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Monthly cash flow, receivables & supplier payables</p>
        </div>
        <Link 
          href="/reports/financial/cash-management" 
          className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-800 transition-colors border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          View More
          <ExternalLink size={12} />
        </Link>
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-2 rounded-xl text-[10px] uppercase tracking-widest font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === tab.id 
                ? "bg-maroon-800 text-white shadow-md" 
                : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <tab.icon size={12} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
        {activeTab === "Flow" && (
          <div className="space-y-6">
            <div className="h-48 w-full mt-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={flowData} margin={{ top: 10, right: 0, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorInflow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorOutflow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#f43f5e" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" tick={{fontSize: 10, fontWeight: 700}} />
                  <YAxis tick={{fontSize: 10}} />
                  <RechartsTooltip formatter={(val: any) => `Rs. ${Number(val).toLocaleString()}`} />
                  <Area type="monotone" dataKey="inflow" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorInflow)" name="Cash Inflow" />
                  <Area type="monotone" dataKey="outflow" stroke="#f43f5e" strokeWidth={2} fillOpacity={1} fill="url(#colorOutflow)" name="Cash Outflow" />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30">
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 rounded-lg">
                    <ArrowDownLeft size={14} />
                  </div>
                  <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Total Inflow (6M)</p>
                </div>
                <h4 className="text-lg font-black text-slate-900 dark:text-white font-mono">
                  Rs. {totals.inflow.toLocaleString()}
                </h4>
              </div>
              <div className="p-4 rounded-2xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30">
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 rounded-lg">
                    <ArrowUpRight size={14} />
                  </div>
                  <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Total Outflow (6M)</p>
                </div>
                <h4 className="text-lg font-black text-slate-900 dark:text-white font-mono">
                  Rs. {totals.outflow.toLocaleString()}
                </h4>
              </div>
            </div>
          </div>
        )}

        {activeTab === "Payables" && (
          <div className="space-y-3">
            {payablesData.length > 0 ? (
              payablesData.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md transition-all">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400">
                      <Truck size={16} />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{item.name}</p>
                      <span className={`text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full mt-1 inline-block ${item.urgency}`}>
                        {item.due}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs font-black font-mono text-rose-600 dark:text-rose-400">{item.amount}</p>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400 py-8 text-center">No outstanding supplier payables</p>
            )}
          </div>
        )}

        {activeTab === "Receivables" && (
          <div className="space-y-3">
            {receivablesData.length > 0 ? (
              receivablesData.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md transition-all">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                      <Users size={16} />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{item.name}</p>
                      <span className={`text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full mt-1 inline-block ${item.urgency}`}>
                        {item.due}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs font-black font-mono text-emerald-600 dark:text-emerald-400">{item.amount}</p>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400 py-8 text-center">No outstanding customer receivables</p>
            )}
          </div>
        )}

        {activeTab === "Forecast" && (
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-4">
            <div className="flex items-center gap-2">
              <Calendar size={18} className="text-maroon-800 dark:text-rose-400" />
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                30-Day Cash Liquidity Projection
              </h4>
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">Expected Customer Inflow:</span>
                <span className="font-black font-mono text-emerald-600">
                  +Rs. {Math.round(receivablesData.reduce((s, r) => s + (Number(r.amount.replace(/\D/g, '')) || 0), 0) * 0.6).toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">Expected Supplier Payments:</span>
                <span className="font-black font-mono text-rose-600">
                  -Rs. {Math.round(payablesData.reduce((s, p) => s + (Number(p.amount.replace(/\D/g, '')) || 0), 0) * 0.5).toLocaleString()}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs font-black">
                <span className="text-slate-900 dark:text-white">Projected Net Monthly Surplus:</span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  +Rs. {Math.round((totals.inflow / 6) * 1.05).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
