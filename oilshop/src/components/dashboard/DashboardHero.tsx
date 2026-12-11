"use client";

import { 
  Plus, 
  ShoppingCart, 
  TrendingUp,
  Receipt,
  ArrowDownRight,
  DollarSign
} from "lucide-react";
import Link from "next/link";
import { useState, useEffect } from "react";

interface DashboardHeroProps {
  userName: string;
  selectedDate?: string;
}

export default function DashboardHero({ userName, selectedDate }: DashboardHeroProps) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [time, setTime] = useState("");
  const [dateStr, setDateStr] = useState("");
  const [metrics, setMetrics] = useState({
    todaySales: 0,
    todayPurchases: 0,
    todayExpenses: 0,
    todayNetProfit: 0,
  });

  const DAILY_TARGET = 500000; // Rs. 5 Lakh Daily Sales Target

  useEffect(() => {
    const savedTheme = localStorage.getItem("theme") as "light" | "dark" | null;
    if (savedTheme) setTheme(savedTheme);

    const handleThemeChange = (e: any) => {
      setTheme(e.detail);
    };
    window.addEventListener("theme-changed", handleThemeChange as any);

    // Live clock
    const updateClock = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false }));
      setDateStr(
        now.toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).toUpperCase()
      );
    };
    updateClock();
    const clockInterval = setInterval(updateClock, 60000);

    const loadMetrics = () => {
      const params = new URLSearchParams();
      if (selectedDate) params.set("date", selectedDate);
      params.set("_t", String(Date.now()));
      fetch(`/api/dashboard?${params.toString()}`, { cache: "no-store" })
        .then(res => res.json())
        .then(json => {
          if (json.ok && json.data) {
            const d = json.data;
            const sales = Number(d.salesToday) || 0;
            const purchases = Number(d.purchasesToday) || 0;
            const expenses = Number(d.expensesToday) || 0;
            const net = d.netProfitToday !== undefined ? Number(d.netProfitToday) : Math.round(sales - purchases - expenses);
            setMetrics({
              todaySales: sales,
              todayPurchases: purchases,
              todayExpenses: expenses,
              todayNetProfit: net,
            });
          }
        })
        .catch(err => console.error("Dashboard hero fetch error:", err));
    };

    loadMetrics();
    window.addEventListener("dashboard-refresh", loadMetrics);

    return () => {
      window.removeEventListener("theme-changed", handleThemeChange as any);
      window.removeEventListener("dashboard-refresh", loadMetrics);
      clearInterval(clockInterval);
    };
  }, [selectedDate]);

  const isLight = theme === "light";
  const targetPct = Math.min(100, Math.round((metrics.todaySales / DAILY_TARGET) * 100));

  const sectionBg = isLight
    ? "bg-gradient-to-br from-maroon-900 via-maroon-800 to-maroon-700"
    : "bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#243247] border border-[#334155]";

  const dividerColor = isLight ? "border-white/10" : "border-[#334155]";
  const subText = isLight ? "text-white/80" : "text-[#E2E8F0]";
  const mutedText = isLight ? "text-white/60" : "text-[#94A3B8]";
  const cardBg = isLight
    ? "bg-white/15 border-white/20 backdrop-blur-sm"
    : "bg-[#243247]/90 border-[#334155] backdrop-blur-sm";
  const circleTrack = isLight ? "text-white/15" : "text-[#334155]";

  const primaryBtn = isLight
    ? "bg-white text-maroon-900 shadow-xl hover:bg-slate-50 hover:-translate-y-0.5 active:translate-y-0"
    : "bg-[#7F1D1D] text-[#F8FAFC] shadow-xl border border-[#4A0E17] hover:bg-[#991B1B] hover:-translate-y-0.5 active:translate-y-0";

  const secondaryBtn = isLight
    ? "bg-white/20 text-white border border-white/30 hover:bg-white/30 hover:-translate-y-0.5 active:translate-y-0"
    : "bg-[#2B3A52] text-[#F8FAFC] border border-[#334155] hover:bg-[#334155] hover:-translate-y-0.5 active:translate-y-0";

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good Morning" : hour < 17 ? "Good Afternoon" : "Good Evening";

  return (
    <section
      className={`relative rounded-3xl p-6 lg:p-8 shadow-xl transition-all duration-500 overflow-hidden ${sectionBg}`}
    >
      {/* Background ambient lighting */}
      <div className="absolute inset-0 overflow-hidden rounded-3xl pointer-events-none">
        <div className="absolute -right-20 -bottom-20 w-80 h-80 rounded-full blur-3xl bg-white/5"></div>
        <div className="absolute right-40 -top-20 w-60 h-60 rounded-full blur-3xl bg-maroon-900/20"></div>
      </div>

      <div className="relative z-10 flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-6">
        
        {/* Left: Clock + Greeting */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-8">
          <div className={`space-y-1 sm:border-r sm:pr-8 border-b sm:border-b-0 pb-4 sm:pb-0 ${dividerColor}`}>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white">
              {time || "—:—"}
            </h2>
            <p className={`text-[10px] sm:text-xs font-bold uppercase tracking-widest ${mutedText}`}>
              {dateStr}
            </p>
            <div className={`mt-3 sm:mt-4 pt-3 sm:pt-4 border-t ${isLight ? "border-white/10" : "border-slate-700/50"}`}>
              <p className={`text-xs sm:text-sm font-semibold ${subText}`}>{greeting},</p>
              <p className="text-lg sm:text-xl font-black text-white">{userName}!</p>
            </div>
          </div>

          {/* Daily Sales Target Ring */}
          <div className={`flex items-center gap-4 p-4 lg:p-5 rounded-2xl border ${cardBg}`}>
            <div className="relative w-16 h-16 sm:w-20 sm:h-20 shrink-0">
              <svg className="w-full h-full transform -rotate-90">
                <circle cx="40" cy="40" r="34" stroke="currentColor" strokeWidth="8" fill="transparent" className={circleTrack} />
                <circle cx="40" cy="40" r="34" stroke="currentColor" strokeWidth="8" fill="transparent"
                  strokeDasharray="213.6" strokeDashoffset={213.6 - (213.6 * targetPct) / 100}
                  strokeLinecap="round"
                  className={`${targetPct >= 80 ? "text-emerald-400" : targetPct >= 40 ? "text-amber-400" : "text-rose-400"} transition-all duration-1000`}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center font-black text-white">
                <span className="text-base sm:text-lg leading-none">{targetPct}%</span>
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <TrendingUp size={14} className="text-amber-400" />
                <p className={`text-[11px] font-bold uppercase tracking-wider ${subText}`}>Daily Sales Target</p>
              </div>
              <h3 className="text-base sm:text-lg font-black text-white mt-0.5">
                Rs. {metrics.todaySales.toLocaleString()} <span className="text-xs font-normal text-white/70">/ 5 Lakh</span>
              </h3>
              <p className={`text-[11px] font-medium ${mutedText}`}>
                {targetPct >= 100 ? "Target Achieved! 🎯" : `${(DAILY_TARGET - metrics.todaySales) > 0 ? "Rs. " + (DAILY_TARGET - metrics.todaySales).toLocaleString() + " remaining" : "Target reached"}`}
              </p>
            </div>
          </div>
        </div>

        {/* Center: Live Today Retail Indicators */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 flex-1 2xl:max-w-2xl">
          {/* Today's Sales */}
          <div className={`p-3.5 rounded-2xl border flex flex-col justify-between ${cardBg}`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold uppercase tracking-wide ${subText}`}>آج کی سیل</span>
              <DollarSign size={14} className="text-emerald-400" />
            </div>
            <div className="mt-2">
              <span className="text-xs text-white/70">Today Sales</span>
              <p className="text-base sm:text-lg font-black text-white leading-tight">
                Rs. {metrics.todaySales.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Today's Purchases */}
          <div className={`p-3.5 rounded-2xl border flex flex-col justify-between ${cardBg}`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold uppercase tracking-wide ${subText}`}>خریداری</span>
              <Receipt size={14} className="text-blue-400" />
            </div>
            <div className="mt-2">
              <span className="text-xs text-white/70">Purchases</span>
              <p className="text-base sm:text-lg font-black text-white leading-tight">
                Rs. {metrics.todayPurchases.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Today's Expenses */}
          <div className={`p-3.5 rounded-2xl border flex flex-col justify-between ${cardBg}`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold uppercase tracking-wide ${subText}`}>اخراجات</span>
              <ArrowDownRight size={14} className="text-amber-400" />
            </div>
            <div className="mt-2">
              <span className="text-xs text-white/70">Expenses</span>
              <p className="text-base sm:text-lg font-black text-white leading-tight">
                Rs. {metrics.todayExpenses.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Today's Net Profit */}
          <div className={`p-3.5 rounded-2xl border flex flex-col justify-between ${cardBg}`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold uppercase tracking-wide ${subText}`}>خالص منافع</span>
              <TrendingUp size={14} className={metrics.todayNetProfit >= 0 ? "text-emerald-400" : "text-rose-400"} />
            </div>
            <div className="mt-2">
              <span className="text-xs text-white/70">Net Profit</span>
              <p className={`text-base sm:text-lg font-black leading-tight ${metrics.todayNetProfit >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                Rs. {metrics.todayNetProfit.toLocaleString()}
              </p>
            </div>
          </div>
        </div>

        {/* Right: Only 2 Main Action Buttons (Sales & Purchase) */}
        <div className="flex sm:flex-row 2xl:flex-col gap-3 shrink-0">
          <Link
            href="/sales/sale-invoice"
            className={`flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl font-black text-sm tracking-wide transition-all ${primaryBtn}`}
          >
            <Plus size={18} strokeWidth={3} />
            <span>New Sale (سیلز)</span>
          </Link>

          <Link
            href="/purchases/purchase-invoice"
            className={`flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl font-black text-sm tracking-wide transition-all ${secondaryBtn}`}
          >
            <ShoppingCart size={18} strokeWidth={2.5} />
            <span>Purchase (خریداری)</span>
          </Link>
        </div>

      </div>
    </section>
  );
}
