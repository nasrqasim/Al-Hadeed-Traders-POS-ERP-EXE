"use client";

import ERPReportLayout from "@/components/erp/reports/ERPReportLayout";
import { Download, Printer, Play, Boxes, Users, Truck, DollarSign, Wallet, TrendingUp, AlertCircle, CheckCircle2, FileSpreadsheet } from "lucide-react";
import { exportToExcel, printPage } from "@/lib/excel";
import { useState, useEffect, useCallback } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, Legend } from 'recharts';

export default function FinancialHealthReportPage() {
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-01-01`;
  });
  const [toDate, setToDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [report, setReport] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleGenerate = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/reports/financial-health?fromDate=${fromDate}&toDate=${toDate}&date=${toDate}`);
      const json = await res.json();
      if (json.ok) setReport(json.data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    handleGenerate();
  }, [handleGenerate]);

  const raw = report?.raw || {};

  const stats = [
    { title: "Stock Value (مالیت)", value: `Rs. ${Math.round(raw.stockValue || 0).toLocaleString()}`, icon: Boxes, iconColor: "text-amber-600", iconBg: "bg-amber-50" },
    { title: "Market Receivables (لینا)", value: `Rs. ${Math.round(raw.totalReceivables || 0).toLocaleString()}`, icon: Users, iconColor: "text-emerald-600", iconBg: "bg-emerald-50" },
    { title: "Party Payables (دینا)", value: `Rs. ${Math.round(raw.totalPayables || 0).toLocaleString()}`, icon: Truck, iconColor: "text-rose-600", iconBg: "bg-rose-50" },
    { title: "Today's Sale (آج کی سیل)", value: `Rs. ${Math.round(raw.dailySales || 0).toLocaleString()}`, icon: DollarSign, iconColor: "text-blue-600", iconBg: "bg-blue-50" },
    { title: "Daily Net Profit (خالص منافع)", value: `Rs. ${Math.round(raw.dailyNetProfit || 0).toLocaleString()}`, icon: TrendingUp, iconColor: raw.dailyNetProfit >= 0 ? "text-emerald-600" : "text-rose-600", iconBg: raw.dailyNetProfit >= 0 ? "bg-emerald-50" : "bg-rose-50" },
  ];

  const Filters = (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Financial Year</label>
          <select className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20">
            <option>Financial Year 2025-26...</option>
          </select>
        </div>
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Date From</label>
          <input 
            type="date" 
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20" 
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </div>
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Date To (As of Date)</label>
          <input 
            type="date" 
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20" 
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </div>
      </div>
      
      <div className="flex justify-end gap-2 mt-2">
        <button 
          onClick={() => exportToExcel(report?.metrics || [], "RetailFinancialHealth.xlsx")}
          className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 flex items-center justify-center gap-1.5"
        >
          <Download size={14} /> Export CSV
        </button>
        <button 
          onClick={printPage}
          className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 flex items-center justify-center gap-1.5"
        >
          <Printer size={14} /> Print
        </button>
        <button 
          className="px-3 py-2 bg-maroon-800 text-white rounded-lg text-[10px] font-bold hover:bg-maroon-900 flex items-center justify-center gap-1.5 shadow-sm shadow-maroon-900/20 disabled:opacity-50"
          onClick={handleGenerate}
          disabled={isLoading}
        >
          <Play size={14} /> {isLoading ? "Generating..." : "Generate Report"}
        </button>
      </div>
    </div>
  );

  const chartData = [
    { name: 'Stock Value', amount: raw.stockValue || 0 },
    { name: 'Receivables (Lena)', amount: raw.totalReceivables || 0 },
    { name: 'Payables (Dena)', amount: raw.totalPayables || 0 },
    { name: 'Working Capital', amount: raw.workingCapital || 0 },
  ];

  return (
    <ERPReportLayout
      title="Retail Financial Health Report"
      description="Tailored retail position for Al Hadeed Traders: Stock Valuation, Market Receivables, Supplier Payables, and Daily Net Profit."
      stats={stats}
      filters={Filters}
      actions={[
        { label: "Print Report", onClick: printPage, icon: Printer },
        { label: "Export Excel", onClick: () => exportToExcel(report?.metrics || [], "FinancialHealth.xlsx"), icon: FileSpreadsheet },
      ]}
    >
      <div className="space-y-6">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400">
            <div className="w-8 h-8 border-4 border-maroon-800 border-t-transparent rounded-full animate-spin mb-4"></div>
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">Calculating retail metrics...</p>
          </div>
        ) : !report ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 mx-4">
            <Boxes size={48} className="mb-4 opacity-30" />
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">Please click Generate Report to inspect retail financial health</p>
          </div>
        ) : (
          <>
            <div className="px-4">
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 shadow-sm">
                <table className="w-full text-left border-collapse min-w-max">
                  <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">INDICATOR (اہم اشارے)</th>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">VALUE (رقم)</th>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">CLASSIFICATION</th>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">HEALTH STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.metrics.map((m: any) => (
                      <tr key={m.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="px-4 py-3 text-xs font-bold text-slate-800 dark:text-slate-100">{m.name}</td>
                        <td className="px-4 py-3 text-xs font-black text-slate-900 dark:text-white font-mono text-right">{m.value}</td>
                        <td className="px-4 py-3 text-xs font-medium text-slate-500 dark:text-slate-400 text-right">{m.target}</td>
                        <td className="px-4 py-3 text-center">
                          <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest inline-flex items-center gap-1 ${
                            m.status === 'Good' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400' : 
                            m.status === 'Warning' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400' : 'bg-slate-100 text-slate-700'
                          }`}>
                            {m.status === 'Good' ? <CheckCircle2 size={10} /> : <AlertCircle size={10} />}
                            {m.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-4">
              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-6 bg-white dark:bg-slate-900 shadow-sm">
                <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 mb-6 uppercase tracking-wider flex items-center gap-2">
                  <Wallet size={16} className="text-maroon-800" /> Retail Capital & Position Overview
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 10, right: 30, left: 40, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fontWeight: 700 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <RechartsTooltip formatter={(val: any) => `Rs. ${Number(val).toLocaleString()}`} />
                      <Bar dataKey="amount" fill="#881337" barSize={50} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </ERPReportLayout>
  );
}
