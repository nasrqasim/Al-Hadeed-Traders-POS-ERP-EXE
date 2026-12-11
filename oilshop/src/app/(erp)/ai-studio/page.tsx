"use client";

import { useState } from "react";
import { 
  Sparkles, 
  Send, 
  Download, 
  Users, 
  Package, 
  TrendingUp, 
  Clock, 
  FileSpreadsheet, 
  Database,
  ArrowRight,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Boxes,
  Droplets,
  Search,
  CheckCircle2,
  Info
} from "lucide-react";
import { exportToExcel } from "@/lib/excel";
import Link from "next/link";

export default function AIStudioPage() {
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [showBackupTools, setShowBackupTools] = useState(false);

  const runQuery = async (promptText: string) => {
    setQuery(promptText);
    setIsLoading(true);
    try {
      const res = await fetch("/api/ai-studio/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: promptText })
      });
      const json = await res.json();
      if (json.ok && json.data) {
        setResult(json.data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const presetQueries = [
    {
      title: "Overdue Customers (>30 Days)",
      prompt: "overdue customers with balance older than 30 days",
      icon: Users,
      desc: "30 din se zyada purana udhaar jin se recovery karni hai",
      color: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border-rose-200 dark:border-rose-900/40"
    },
    {
      title: "Top 10 Selling Products",
      prompt: "top 10 selling products in shop",
      icon: Package,
      desc: "Dukan ki sab se ziyada bikne wali top 10 cheezein",
      color: "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border-blue-200 dark:border-blue-900/40"
    },
    {
      title: "Highest Profit Items",
      prompt: "highest profit margin items and products",
      icon: TrendingUp,
      desc: "Top products jin mein sab se ziyada percentage munafa milta hai",
      color: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/40"
    },
    {
      title: "Vehicle Wash Services Record",
      prompt: "vehicle wash service timing and revenue record",
      icon: Droplets,
      desc: "گاڑی واش سروسز کی تعداد، ٹائمنگ اور کل آمدنی کا ریکارڈ",
      color: "bg-cyan-50 text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-400 border-cyan-200 dark:border-cyan-900/40"
    }
  ];

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="p-8 rounded-3xl bg-gradient-to-r from-slate-900 via-slate-800 to-maroon-950 text-white shadow-xl border border-slate-800 relative overflow-hidden">
        <div className="relative z-10 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-amber-300 text-xs font-bold mb-4 backdrop-blur-sm">
            <Sparkles size={14} /> Smart AI Business Assistant
          </div>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight mb-3">
            Al Hadeed Traders Business Intelligence
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed font-medium">
            Apni oil agency aur dukaan ke mukammal real database se live jawab hasil karein. Kisi bhi engine oil (Atlas, Shell, ZIC) ka total munafa, overdue customers, ya gariyon ki dhulai ka record aik click par.
          </p>
        </div>
      </div>

      {/* Quick Command Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {presetQueries.map((preset) => (
          <button
            key={preset.title}
            onClick={() => runQuery(preset.prompt)}
            className={`p-5 rounded-2xl border text-left transition-all hover:scale-[1.02] cursor-pointer shadow-sm hover:shadow-md ${preset.color}`}
          >
            <div className="flex items-center justify-between mb-2">
              <preset.icon size={22} />
              <ArrowRight size={14} className="opacity-60" />
            </div>
            <h3 className="text-sm font-black mb-1">{preset.title}</h3>
            <p className="text-xs opacity-80 leading-relaxed">{preset.desc}</p>
          </button>
        ))}
      </div>

      {/* Command Box Input */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-800">
        <label className="text-[11px] font-black text-slate-400 uppercase tracking-wider block mb-2">
          Ask Assistant / Enter Business Natural Language Query (کوئی بھی سوال یا پروڈکٹ کا نام لکھیں)
        </label>
        <div className="flex items-center gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && query.trim()) runQuery(query); }}
            placeholder="مثلاً: Atlas 20W50 SG ka total profit kitna hai, Wash service record, Aslam ka balance, etc."
            className="flex-1 px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-maroon-800/30 text-slate-900 dark:text-white"
          />
          <button
            onClick={() => { if (query.trim()) runQuery(query); }}
            disabled={isLoading || !query.trim()}
            className="px-6 py-3.5 bg-maroon-800 hover:bg-maroon-900 text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center gap-2 shadow-md shadow-maroon-900/20 disabled:opacity-50 cursor-pointer"
          >
            {isLoading ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
            ) : (
              <>
                <Send size={14} />
                <span>Search</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Results View */}
      {result && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-7 shadow-sm border border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <span className="text-[10px] font-black text-maroon-800 dark:text-rose-400 uppercase tracking-widest block mb-1">
                Generated Live Intelligence Report
              </span>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">{result.title}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-3xl">{result.summary}</p>
            </div>
            {result.data && result.data.length > 0 && (
              <button
                onClick={() => exportToExcel(result.data, `${result.intent || "AI_Report"}.xlsx`)}
                className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-xs font-bold flex items-center gap-2 hover:bg-emerald-100 transition-colors"
              >
                <FileSpreadsheet size={14} />
                <span>Export Excel</span>
              </button>
            )}
          </div>

          {/* Service Notice if present */}
          {result.serviceNotice && (
            <div className="p-3.5 bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-900/40 rounded-2xl flex items-center gap-2.5 text-xs font-bold text-cyan-800 dark:text-cyan-300">
              <Info size={16} />
              <span>{result.serviceNotice}</span>
            </div>
          )}

          {/* Breakdown cards for Wash Services if present */}
          {result.breakdown && Array.isArray(result.breakdown) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              {result.breakdown.map((item: any, i: number) => (
                <div key={i} className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-black text-slate-800 dark:text-white truncate">{item.name}</p>
                  <div className="flex items-center justify-between mt-1 text-[11px]">
                    <span className="text-slate-500 font-bold">{item.count}</span>
                    <span className="text-cyan-700 dark:text-cyan-400 font-black">{item.totalRevenue}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Table display */}
          {result.data && result.data.length > 0 ? (
            <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-2xl">
              <table className="w-full text-left border-collapse min-w-max">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    {(result.columns || []).map((col: string, idx: number) => (
                      <th key={idx} className="px-5 py-3 text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                        {col}
                      </th>
                    ))}
                    {result.intent === "overdue_customers" && (
                      <th className="px-5 py-3 text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest text-right">
                        Action
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {result.data.map((row: any, rIdx: number) => (
                    <tr key={rIdx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      {result.intent === "overdue_customers" ? (
                        <>
                          <td className="px-5 py-3.5 font-bold text-slate-900 dark:text-white">{row.name}</td>
                          <td className="px-5 py-3.5 font-mono text-slate-600 dark:text-slate-300">{row.phone}</td>
                          <td className="px-5 py-3.5 font-black font-mono text-rose-600 dark:text-rose-400">Rs. {row.balance.toLocaleString()}</td>
                          <td className="px-5 py-3.5 font-bold text-amber-600">{row.daysOverdue} Days</td>
                          <td className="px-5 py-3.5">
                            <span className="px-2.5 py-1 rounded-full text-[9px] font-black uppercase bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                              {row.status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <Link 
                              href={`/maintain/customer-balances?customerId=${row.id}`}
                              className="text-[11px] font-black text-maroon-800 dark:text-rose-400 hover:underline inline-flex items-center gap-1"
                            >
                              Khata <ArrowRight size={11} />
                            </Link>
                          </td>
                        </>
                      ) : (
                        // Generic clean dynamic row mapping
                        Object.entries(row)
                          .filter(([key]) => !["id", "rawRevenue", "rawMargin", "rawProfit", "rawTotal"].includes(key))
                          .map(([_, val]: any, cIdx: number) => (
                            <td key={cIdx} className="px-5 py-3.5 font-semibold text-slate-800 dark:text-slate-200">
                              {String(val ?? "")}
                            </td>
                          ))
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-6 text-center">No matching records found for this query.</p>
          )}
        </div>
      )}

      {/* Backup & System Data Utilities (Adjusted neatly to background/side accordion) */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden bg-white dark:bg-slate-900 shadow-sm">
        <button
          onClick={() => setShowBackupTools(!showBackupTools)}
          className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
        >
          <div className="flex items-center gap-3">
            <Database size={18} className="text-slate-400" />
            <div>
              <h4 className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                System Backup & Data Utilities (بیک اپ ٹولز)
              </h4>
              <p className="text-[11px] text-slate-400">Database JSON exports, template downloads, and restore tools</p>
            </div>
          </div>
          {showBackupTools ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
        </button>

        {showBackupTools && (
          <div className="p-6 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Link
              href="/settings/backup"
              className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center gap-3 hover:border-maroon-800 transition-colors"
            >
              <Database size={18} className="text-maroon-800" />
              <div>
                <p className="text-xs font-black text-slate-800 dark:text-white">Full System Backup</p>
                <p className="text-[10px] text-slate-400">Download all data as JSON</p>
              </div>
            </Link>
            <Link
              href="/maintain/import-templates"
              className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center gap-3 hover:border-maroon-800 transition-colors"
            >
              <Download size={18} className="text-emerald-600" />
              <div>
                <p className="text-xs font-black text-slate-800 dark:text-white">Import Templates</p>
                <p className="text-[10px] text-slate-400">Excel / CSV upload formats</p>
              </div>
            </Link>
            <Link
              href="/settings/documents"
              className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center gap-3 hover:border-maroon-800 transition-colors"
            >
              <ShieldCheck size={18} className="text-blue-600" />
              <div>
                <p className="text-xs font-black text-slate-800 dark:text-white">Document Settings</p>
                <p className="text-[10px] text-slate-400">Configure vouchers & prefixes</p>
              </div>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
