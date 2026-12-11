"use client";

import ERPReportLayout from "@/components/erp/reports/ERPReportLayout";
import { Download, Printer, Play, Wallet, ArrowUpRight, ArrowDownRight, Scale, Search, FileSpreadsheet, List, AlignJustify, X, Eye } from "lucide-react";
import { exportToExcel, printPage } from "@/lib/excel";
import { useState, useEffect } from "react";

export default function LedgerReportPage() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [financialYears, setFinancialYears] = useState<any[]>([]);
  const [selectedFY, setSelectedFY] = useState<string>("All");
  const [selectedAccount, setSelectedAccount] = useState<any>(null);
  const [accountSearch, setAccountSearch] = useState("");
  const [openingBalance, setOpeningBalance] = useState({ amount: 0, type: "Dr" });
  const [viewMode, setViewMode] = useState<"summarized" | "detailed">("detailed");
  const [selectedType, setSelectedType] = useState<string>("All");
  const [activeModalRow, setActiveModalRow] = useState<any>(null);

  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [toDate, setToDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [data, setData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    async function fetchMetadata() {
      try {
        const [accRes, fyRes] = await Promise.all([
          fetch("/api/accounts"),
          fetch("/api/financial-years")
        ]);
        const [accJson, fyJson] = await Promise.all([accRes.json(), fyRes.json()]);
        if (accJson.ok && Array.isArray(accJson.data)) setAccounts(accJson.data);
        if (fyJson.ok && Array.isArray(fyJson.data)) setFinancialYears(fyJson.data);
      } catch (e) {
        console.error("Error fetching ledger metadata:", e);
      }
    }
    fetchMetadata();
  }, []);

  const handleFYChange = (fyName: string) => {
    setSelectedFY(fyName);
    if (fyName === "All") return;
    const fy = financialYears.find(y => y.name === fyName || y._id === fyName);
    if (fy && fy.startDate && fy.endDate) {
      setFromDate(fy.startDate.slice(0, 10));
      setToDate(fy.endDate.slice(0, 10));
    }
  };

  const filteredAccounts = accounts.filter(acc => {
    if (!accountSearch.trim()) return true;
    const q = accountSearch.toLowerCase();
    const code = String(acc.code || "").toLowerCase();
    const name = String(acc.name || acc.title || "").toLowerCase();
    return code.includes(q) || name.includes(q);
  });

  const getTypeLabel = (row: any) => {
    const vn = String(row.voucherNo || "").toUpperCase();
    const t = String(row.type || "").toUpperCase();
    if (t === "CPV" || vn.startsWith("CPV")) return { label: "CPV", bg: "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400" };
    if (t === "BPV" || vn.startsWith("BPV")) return { label: "BPV", bg: "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400" };
    if (vn.startsWith("SI") || vn.startsWith("INV") || vn.startsWith("SL")) return { label: "Sale", bg: "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400" };
    if (vn.startsWith("PI") || vn.startsWith("PUR")) return { label: "Purchase", bg: "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400" };
    if (vn.startsWith("CR")) return { label: "Receipt", bg: "bg-cyan-100 dark:bg-cyan-900/30 text-cyan-700 dark:text-cyan-400" };
    if (vn.startsWith("JV")) return { label: "Journal", bg: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300" };
    return { label: "Journal", bg: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300" };
  };

  const handleGenerate = async () => {
    if (!selectedAccount) return alert("Please select an account first");
    setIsLoading(true);
    setHasSearched(true);
    try {
      const queryParams = new URLSearchParams({
        accountCode: String(selectedAccount.code || ""),
        accountId: String(selectedAccount._id || selectedAccount.id || ""),
      });
      const res = await fetch(`/api/journal-entries?${queryParams.toString()}`);
      const json = await res.json();
      if (json.ok && Array.isArray(json.data)) {
        const fromTime = fromDate ? new Date(fromDate).setHours(0, 0, 0, 0) : 0;
        const toTime = toDate ? new Date(toDate).setHours(23, 59, 59, 999) : Infinity;

        // Initialize with initial opening balance from Chart of Accounts
        const baseOpening = Number(selectedAccount.openingBalance) || 0;
        let priorBalance = baseOpening;
        const inRange: any[] = [];

        // Determine if selected account is an expense account
        const accCode = String(selectedAccount.code || "").toLowerCase();
        const accType = String(selectedAccount.type || "").toLowerCase();
        const isExpense = accCode.startsWith("0786") || accCode.includes("786") || accCode === "9865" || accCode.startsWith("5") || accCode.startsWith("6") || accType.includes("expense");

        json.data.forEach((row: any) => {
          // If expense account, strictly exclude any sales invoice entries
          if (isExpense) {
            const rem = String(row.remarks || "").toLowerCase();
            const vn = String(row.voucherNo || "").toUpperCase();
            if (rem.includes("sales invoice") || rem.includes("sale invoice") || vn.startsWith("SI-") || vn.startsWith("SL-") || vn.startsWith("INV-")) {
              return;
            }
          }

          const t = new Date(row.date || row.createdAt || 0).getTime();
          const net = (Number(row.debit) || 0) - (Number(row.credit) || 0);

          if (t < fromTime) {
            priorBalance += net;
          } else if (t <= toTime) {
            // Check Transaction Type filter (AND logic)
            if (selectedType !== "All") {
              const rowType = getTypeLabel(row).label;
              if (rowType !== selectedType && String(row.type || "").toUpperCase() !== selectedType.toUpperCase()) {
                return;
              }
            }
            inRange.push(row);
          }
        });

        setOpeningBalance({
          amount: Math.abs(priorBalance),
          type: priorBalance >= 0 ? "Dr" : "Cr"
        });

        let running = priorBalance;
        const balancedData = inRange.map((row: any) => {
          running += (Number(row.debit) || 0) - (Number(row.credit) || 0);
          return {
            ...row,
            balance: Math.abs(running),
            balType: running >= 0 ? "Dr" : "Cr"
          };
        });

        // If summarized view: group by voucher/date
        if (viewMode === "summarized") {
          const grouped: Record<string, any> = {};
          balancedData.forEach((row: any) => {
            const key = row.voucherNo || row.date?.slice(0, 10) || "Unknown";
            if (!grouped[key]) {
              grouped[key] = { ...row, debitTotal: 0, creditTotal: 0, count: 0 };
            }
            grouped[key].debitTotal += Number(row.debit) || 0;
            grouped[key].creditTotal += Number(row.credit) || 0;
            grouped[key].balance = row.balance;
            grouped[key].balType = row.balType;
            grouped[key].count++;
          });
          setData(Object.values(grouped).map(g => ({
            ...g,
            debit: g.debitTotal,
            credit: g.creditTotal,
            remarks: g.count > 1 ? `${g.count} transactions grouped` : g.remarks
          })));
        } else {
          setData(balancedData);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const totalDebit = data.reduce((s, r) => s + (r.debit || 0), 0);
  const totalCredit = data.reduce((s, r) => s + (r.credit || 0), 0);
  const closingBalance = data.length > 0 ? data[data.length - 1].balance : openingBalance.amount;
  const closingType = data.length > 0 ? data[data.length - 1].balType : openingBalance.type;

  const stats = [
    { title: "Opening Balance", value: openingBalance.amount.toLocaleString(undefined, {minimumFractionDigits: 2}), icon: Wallet, iconColor: "text-slate-600 dark:text-slate-300", iconBg: "bg-slate-50 dark:bg-slate-800/50", iconLabel: openingBalance.type },
    { title: "Total Debit", value: totalDebit.toLocaleString(undefined, {minimumFractionDigits: 2}), icon: ArrowUpRight, iconColor: "text-emerald-600", iconBg: "bg-emerald-50" },
    { title: "Total Credit", value: totalCredit.toLocaleString(undefined, {minimumFractionDigits: 2}), icon: ArrowDownRight, iconColor: "text-rose-600", iconBg: "bg-rose-50" },
    { title: "Closing Balance", value: closingBalance.toLocaleString(undefined, {minimumFractionDigits: 2}), icon: Scale, iconColor: "text-blue-600", iconBg: "bg-blue-50", iconLabel: closingType, valueColor: "text-blue-600" },
  ];

  const Filters = (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="space-y-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-1">
            Financial Year
          </label>
          <select 
            value={selectedFY} 
            onChange={(e) => handleFYChange(e.target.value)}
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20 text-slate-800 dark:text-white"
          >
            <option value="All">All Years</option>
            {financialYears.map((fy: any) => (
              <option key={fy._id} value={fy.name}>{fy.name} {fy.status === "Current" ? "★" : ""}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1 lg:col-span-2">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center justify-between">
            <span>🔍 Account <span className="text-rose-500">*</span></span>
            {selectedAccount && <span className="text-[9px] text-emerald-600 font-bold">✓ {selectedAccount.code} - {selectedAccount.title || selectedAccount.name}</span>}
          </label>
          <div className="space-y-1">
            <input
              type="text"
              placeholder="Search account (e.g. 07864, Dokan, Fuel, Cash)..."
              value={accountSearch}
              onChange={(e) => setAccountSearch(e.target.value)}
              className="w-full px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20 text-slate-800 dark:text-white"
            />
            <select 
              className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-bold focus:outline-none focus:ring-2 focus:ring-maroon-800/20 text-slate-800 dark:text-white"
              value={selectedAccount?.code || ""}
              onChange={(e) => {
                const acc = accounts.find(a => a.code === e.target.value);
                setSelectedAccount(acc || null);
              }}
            >
              <option value="">-- Select Account ({filteredAccounts.length} available) --</option>
              {filteredAccounts.map(acc => (
                <option key={acc._id} value={acc.code}>{acc.code} — {acc.title || acc.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">From Date</label>
          <input 
            type="date" 
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20 text-slate-800 dark:text-white" 
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">To Date</label>
          <input 
            type="date" 
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20 text-slate-800 dark:text-white" 
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Type</label>
          <select 
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20 text-slate-800 dark:text-white"
          >
            <option value="All">All Types</option>
            <option value="CPV">CPV (Cash Payment)</option>
            <option value="BPV">BPV (Bank Payment)</option>
            <option value="Sale">Sale</option>
            <option value="Purchase">Purchase</option>
            <option value="Receipt">Receipt</option>
            <option value="Journal">Journal (JV)</option>
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">View Mode</label>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewMode("detailed")}
              className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold transition-all ${viewMode === "detailed" ? "bg-maroon-800 text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400"}`}
            >
              <AlignJustify size={12} />
              Detailed
            </button>
            <button
              type="button"
              onClick={() => setViewMode("summarized")}
              className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold transition-all ${viewMode === "summarized" ? "bg-maroon-800 text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400"}`}
            >
              <List size={12} />
              Summary
            </button>
          </div>
        </div>
      </div>
      
      <div className="flex justify-end gap-2 mt-2">
        <button 
          className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-center gap-1.5"
          onClick={() => exportToExcel(data, `Ledger_${selectedAccount?.code || "Report"}.xlsx`)}
        >
          <Download size={14} /> Export CSV
        </button>
        <button 
          className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-center gap-1.5"
          onClick={printPage}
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

  return (
    <ERPReportLayout
      title="Ledger Report"
      description="Detailed transaction history and running balances for a specific accounting head."
      stats={stats}
      filters={Filters}
      actions={[
        { label: "Print Ledger", onClick: printPage, icon: Printer },
        { label: "Export Excel", onClick: () => exportToExcel(data, `Ledger_${selectedAccount?.code || "Report"}.xlsx`), icon: FileSpreadsheet },
      ]}
    >
      <div className="space-y-6">
        {!hasSearched ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-800/30 mx-4">
            <Search size={48} className="mb-4 opacity-30" />
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">Select an account and date range, then click Generate Report</p>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">Supports expense accounts (07861, 07862, 07864, 9865) and all other accounts</p>
          </div>
        ) : (
          <div className="px-4">
            <div className="mb-4 p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-maroon-800 dark:text-maroon-400">{selectedAccount?.code} — {selectedAccount?.title || selectedAccount?.name}</h2>
                <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">{fromDate} to {toDate} &nbsp;|&nbsp; Type: {selectedAccount?.type || 'N/A'} &nbsp;|&nbsp; Mode: {viewMode === "detailed" ? "Detailed" : "Summarized"}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500 dark:text-slate-400">{data.length} transaction{data.length !== 1 ? "s" : ""}</p>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900">
              <table className="w-full text-left border-collapse min-w-max">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">DATE</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">VOUCHER NO</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">TYPE</th>
                    {viewMode === "detailed" && (
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">PAYEE / PARTY</th>
                    )}
                    <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">DESCRIPTION / REMARKS</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-right">DEBIT</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-right">CREDIT</th>
                    <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-right">BALANCE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {/* Opening Balance Row */}
                  <tr className="bg-blue-50/50 dark:bg-blue-950/20">
                    <td className="px-4 py-2.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">{fromDate}</td>
                    <td className="px-4 py-2.5 text-[11px] font-bold text-slate-400 dark:text-slate-500">—</td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 rounded text-[9px] font-bold uppercase tracking-widest">Opening</span>
                    </td>
                    {viewMode === "detailed" && <td className="px-4 py-2.5 text-[11px] text-slate-400">—</td>}
                    <td className="px-4 py-2.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">Opening Balance</td>
                    <td className="px-4 py-2.5 text-[11px] font-medium text-right text-slate-500 dark:text-slate-400">
                      {openingBalance.type === "Dr" ? openingBalance.amount.toLocaleString(undefined, {minimumFractionDigits: 2}) : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-[11px] font-medium text-right text-slate-500 dark:text-slate-400">
                      {openingBalance.type === "Cr" ? openingBalance.amount.toLocaleString(undefined, {minimumFractionDigits: 2}) : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-[11px] font-black text-right text-blue-700 dark:text-blue-400">
                      {openingBalance.amount.toLocaleString(undefined, {minimumFractionDigits: 2})} <span className="text-[9px] font-black ml-1">{openingBalance.type}</span>
                    </td>
                  </tr>

                  {data.length === 0 ? (
                    <tr>
                      <td colSpan={viewMode === "detailed" ? 8 : 7} className="px-4 py-10 text-center text-slate-400 text-xs italic">No transactions found for this account in the selected date range</td>
                    </tr>
                  ) : (
                    data.map((row, i) => {
                      const typeInfo = getTypeLabel(row);
                      return (
                        <tr 
                          key={i} 
                          onClick={() => setActiveModalRow(row)}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                          title="Click to view full transaction details"
                        >
                          <td className="px-4 py-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            {new Date(row.date || row.createdAt || "").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                          </td>
                          <td className="px-4 py-3 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1">
                            {row.voucherNo || "—"}
                            <Eye size={11} className="opacity-40" />
                          </td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-widest ${typeInfo.bg}`}>
                              {typeInfo.label}
                            </span>
                          </td>
                          {viewMode === "detailed" && (
                            <td className="px-4 py-3 text-[11px] font-medium text-slate-600 dark:text-slate-300 max-w-[120px] truncate">
                              {row.payee || row.partyName || "—"}
                            </td>
                          )}
                          <td className="px-4 py-3 text-[11px] font-medium text-slate-600 dark:text-slate-300 max-w-[200px]">
                            <span className="block truncate" title={row.remarks}>{row.remarks || "—"}</span>
                          </td>
                          <td className="px-4 py-3 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 text-right">
                            {row.debit > 0 ? row.debit.toLocaleString(undefined, {minimumFractionDigits: 2}) : "—"}
                          </td>
                          <td className="px-4 py-3 text-[11px] font-semibold text-rose-700 dark:text-rose-400 text-right">
                            {row.credit > 0 ? row.credit.toLocaleString(undefined, {minimumFractionDigits: 2}) : "—"}
                          </td>
                          <td className="px-4 py-3 text-[11px] font-black text-slate-800 dark:text-slate-100 text-right">
                            {row.balance.toLocaleString(undefined, {minimumFractionDigits: 2})} <span className="text-[9px] font-black text-blue-600 dark:text-blue-400 ml-1">{row.balType}</span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                  {/* Closing Balance Row */}
                  <tr className="bg-slate-100 dark:bg-slate-800 font-black border-t-2 border-slate-300 dark:border-slate-600">
                    <td colSpan={viewMode === "detailed" ? 4 : 3} className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-slate-700 dark:text-slate-200">Closing Balance</td>
                    {viewMode === "detailed" && <td></td>}
                    <td className="px-4 py-3 text-[11px] text-right text-emerald-700 dark:text-emerald-400">{totalDebit.toLocaleString(undefined, {minimumFractionDigits: 2})}</td>
                    <td className="px-4 py-3 text-[11px] text-right text-rose-700 dark:text-rose-400">{totalCredit.toLocaleString(undefined, {minimumFractionDigits: 2})}</td>
                    <td className="px-4 py-3 text-[11px] text-right text-blue-700 dark:text-blue-400">
                      {closingBalance.toLocaleString(undefined, {minimumFractionDigits: 2})} <span className="text-[9px] ml-1">{closingType}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Transaction Details Modal */}
      {activeModalRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2e2e2e] rounded-2xl w-full max-w-lg p-6 shadow-2xl text-slate-900 dark:text-white space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-maroon-800 dark:text-white">Transaction Details</h3>
                <p className="text-xs text-slate-400 font-medium">Voucher #{activeModalRow.voucherNo || "—"}</p>
              </div>
              <button 
                onClick={() => setActiveModalRow(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 dark:bg-[#121212] rounded-xl border border-slate-100 dark:border-[#2e2e2e]">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Date</span>
                <span className="font-bold text-slate-800 dark:text-white">
                  {new Date(activeModalRow.date || activeModalRow.createdAt || "").toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })}
                </span>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#121212] rounded-xl border border-slate-100 dark:border-[#2e2e2e]">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Type</span>
                <span className="font-bold text-slate-800 dark:text-white">{getTypeLabel(activeModalRow).label}</span>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#121212] rounded-xl border border-slate-100 dark:border-[#2e2e2e]">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Account</span>
                <span className="font-bold text-slate-800 dark:text-white">{selectedAccount?.code} - {selectedAccount?.title || selectedAccount?.name}</span>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#121212] rounded-xl border border-slate-100 dark:border-[#2e2e2e]">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Payee / Party</span>
                <span className="font-bold text-slate-800 dark:text-white">{activeModalRow.payee || activeModalRow.partyName || "—"}</span>
              </div>
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/20 rounded-xl border border-emerald-100 dark:border-emerald-900/30">
                <span className="text-[9px] font-black text-emerald-600 uppercase tracking-widest block">Debit</span>
                <span className="font-black text-sm text-emerald-700 dark:text-emerald-400">
                  Rs. {Number(activeModalRow.debit || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}
                </span>
              </div>
              <div className="p-3 bg-rose-50 dark:bg-rose-950/20 rounded-xl border border-rose-100 dark:border-rose-900/30">
                <span className="text-[9px] font-black text-rose-600 uppercase tracking-widest block">Credit</span>
                <span className="font-black text-sm text-rose-700 dark:text-rose-400">
                  Rs. {Number(activeModalRow.credit || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}
                </span>
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-[#121212] rounded-xl border border-slate-100 dark:border-[#2e2e2e] text-xs">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block mb-1">Remarks / Purpose</span>
              <p className="text-slate-700 dark:text-slate-200 font-medium leading-relaxed">{activeModalRow.remarks || "No narration provided."}</p>
            </div>

            <div className="flex justify-between items-center pt-2">
              <div className="text-xs">
                <span className="text-slate-400 text-[10px]">Running Balance: </span>
                <span className="font-black text-blue-600 dark:text-blue-400">
                  Rs. {Number(activeModalRow.balance || 0).toLocaleString(undefined, {minimumFractionDigits: 2})} {activeModalRow.balType}
                </span>
              </div>
              <button 
                onClick={() => setActiveModalRow(null)}
                className="px-4 py-2 bg-maroon-800 hover:bg-maroon-900 text-white rounded-xl text-xs font-bold transition-all shadow-md"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}
    </ERPReportLayout>
  );
}
