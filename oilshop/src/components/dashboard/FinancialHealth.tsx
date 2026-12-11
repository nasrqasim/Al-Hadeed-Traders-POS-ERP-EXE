"use client";

import { useState, useEffect } from "react";
import { 
  Boxes, 
  ExternalLink, 
  TrendingUp, 
  TrendingDown, 
  DollarSign, 
  Users, 
  Truck, 
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles
} from "lucide-react";
import Link from "next/link";

export default function FinancialHealth() {
  const [data, setData] = useState({
    stockValue: 0,
    itemCount: 0,
    receivables: 0,
    payables: 0,
    cashBank: 0,
    salesToday: 0,
    expensesToday: 0,
    dailyNetProfit: 0,
    workingCapital: 0,
    grossMarginPercent: 0,
    netMarginPercent: 0
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchHealth = async () => {
      try {
        const res = await fetch(`/api/dashboard?_t=${Date.now()}`, { cache: "no-store" });
        const json = await res.json();
        if (json.ok) {
          const d = json.data;
          const cash = d.cashBank?.current || 0;
          const ar = d.totalCustomerReceivables ?? (d.receivables?.current || 0);
          const ap = d.totalVendorPayables ?? (d.payables?.current || 0);
          const stock = d.totalStockValue || 0;
          const salesToday = d.salesToday || 0;
          const expensesToday = d.expensesToday || 0;
          const dailyNetProfit = d.netProfitToday !== undefined ? Number(d.netProfitToday) : 0;

          setData({
            stockValue: stock,
            itemCount: d.totalItemCount || 0,
            receivables: ar,
            payables: ap,
            cashBank: cash,
            salesToday,
            expensesToday,
            dailyNetProfit,
            workingCapital: d.workingCapital ?? (cash + ar - ap),
            grossMarginPercent: d.grossMarginPercent || 0,
            netMarginPercent: d.netMarginPercent || 0
          });
        }
      } catch (e) {
        console.error("FinancialHealth fetch error:", e);
      } finally {
        setIsLoading(false);
      }
    };
    fetchHealth();
    window.addEventListener("dashboard-refresh", fetchHealth);
    return () => window.removeEventListener("dashboard-refresh", fetchHealth);
  }, []);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-7 shadow-sm border border-slate-100 dark:border-slate-800 h-full transition-all duration-300 flex flex-col justify-between">
      {/* Header */}
      <div>
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-400 rounded-2xl border border-rose-100 dark:border-rose-900/40">
              <Sparkles size={20} />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight">Financial Health & Retail Position</h2>
              <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Oil Agency Real-Time Balance & Performance</p>
            </div>
          </div>
          <Link 
            href="/reports/financial/health" 
            className="flex items-center gap-1.5 text-xs font-bold text-rose-800 dark:text-rose-400 hover:text-rose-900 transition-colors bg-rose-50 dark:bg-rose-950/30 px-3 py-1.5 rounded-xl border border-rose-100 dark:border-rose-900/40"
          >
            <span>Full Report</span>
            <ExternalLink size={13} />
          </Link>
        </div>

        {/* 3 Core Retail Indicators */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          {/* 1. Stock Value */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-50/70 to-orange-50/30 dark:from-amber-950/20 dark:to-orange-950/10 border border-amber-200/60 dark:border-amber-900/30">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-black text-amber-700 dark:text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
                <Boxes size={14} /> Stock Value (مالیت)
              </span>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300">
                {data.itemCount} Items
              </span>
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-white font-mono tracking-tight">
              Rs. {Math.round(data.stockValue).toLocaleString()}
            </p>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1">
              Dukan & godam mein mojood total maal ki maliyat
            </p>
          </div>

          {/* 2. Receivables & Payables */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-blue-50/70 to-indigo-50/30 dark:from-blue-950/20 dark:to-indigo-950/10 border border-blue-200/60 dark:border-blue-900/30">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-black text-blue-700 dark:text-blue-400 uppercase tracking-widest flex items-center gap-1.5">
                <Users size={14} /> Udhaar (لین دین)
              </span>
              <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">Net Position</span>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                  <ArrowDownRight size={13} /> Market Lena:
                </span>
                <span className="text-sm font-black text-emerald-700 dark:text-emerald-400 font-mono">
                  Rs. {Math.round(data.receivables).toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1">
                  <ArrowUpRight size={13} /> Parties Dena:
                </span>
                <span className="text-sm font-black text-rose-700 dark:text-rose-400 font-mono">
                  Rs. {Math.round(data.payables).toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          {/* 3. Daily Cash & Net Profit */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-50/70 to-teal-50/30 dark:from-emerald-950/20 dark:to-teal-950/10 border border-emerald-200/60 dark:border-emerald-900/30">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
                <DollarSign size={14} /> Today (آج کی کارکردگی)
              </span>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                data.dailyNetProfit >= 0 ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300" : "bg-rose-100 text-rose-800"
              }`}>
                {data.dailyNetProfit >= 0 ? "+ Profit" : "- Loss"}
              </span>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Sale:</span>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 font-mono">Rs. {Math.round(data.salesToday).toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Kharche:</span>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 font-mono">Rs. {Math.round(data.expensesToday).toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-emerald-200/50 dark:border-emerald-900/30">
                <span className="text-xs font-black text-slate-900 dark:text-white">Net Profit:</span>
                <span className={`text-sm font-black font-mono ${data.dailyNetProfit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                  Rs. {Math.round(data.dailyNetProfit).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Liquid Cash Banner */}
      <Link 
        href="/reports/bank-ledger"
        className="block bg-gradient-to-r from-slate-900 via-slate-800 to-maroon-950 text-white rounded-2xl p-5 shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all group cursor-pointer border border-slate-700/60"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-white/10 rounded-xl group-hover:bg-white/20 transition-colors">
              <Wallet size={22} className="text-emerald-400" />
            </div>
            <div>
              <p className="text-[10px] font-black text-emerald-400 uppercase tracking-widest">Available Liquid Cash & Banks</p>
              <h3 className="text-2xl font-black font-mono tracking-tight text-white">
                Rs. {Math.round(data.cashBank).toLocaleString()}
              </h3>
            </div>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-black text-white/60 uppercase tracking-wider block">Working Capital</span>
            <span className="text-sm font-black text-amber-300 font-mono">Rs. {Math.round(data.workingCapital).toLocaleString()}</span>
          </div>
        </div>
      </Link>
    </div>
  );
}
