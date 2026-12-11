"use client";

import { useEffect, useState, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { 
  Building2, 
  Wallet, 
  ArrowRightLeft, 
  Printer, 
  FileSpreadsheet, 
  Eye, 
  X, 
  Search, 
  ArrowUpRight, 
  ArrowDownLeft, 
  Calendar,
  ExternalLink,
  ChevronDown,
  CreditCard
} from "lucide-react";
import { exportToExcel, printPage } from "@/lib/excel";
import { loadInvoiceById } from "@/lib/loadInvoice";
import FundTransferModal from "@/components/banking/FundTransferModal";

export default function BankLedgerPage() {
  const searchParams = useSearchParams();
  const initialBankId = searchParams?.get("bankId") || "";

  const [banks, setBanks] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState(initialBankId);
  const [ledgerData, setLedgerData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const [dateRange, setDateRange] = useState("thisMonth");
  const [customFromDate, setCustomFromDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customToDate, setCustomToDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  // Invoice view modal state
  const [selectedInvoice, setSelectedInvoice] = useState<any | null>(null);
  const [loadingInvoice, setLoadingInvoice] = useState(false);

  // Fund transfer modal state
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);

  // Load banks list
  useEffect(() => {
    async function fetchBanks() {
      try {
        const res = await fetch("/api/banks");
        const json = await res.json();
        if (json.ok) {
          setBanks(json.data || []);
          if (!selectedBankId && json.data.length > 0) {
            setSelectedBankId(String(json.data[0]._id || json.data[0].id));
          }
        }
      } catch (err) {
        console.error("Failed to load banks:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchBanks();
  }, []);

  // Fetch bank ledger data
  const fetchLedger = async () => {
    if (!selectedBankId) return;
    setLoadingLedger(true);
    try {
      const res = await fetch(`/api/reports/bank-ledger?bankId=${selectedBankId}`);
      const json = await res.json();
      if (json.ok) {
        setLedgerData(json.data);
      }
    } catch (err) {
      console.error("Failed to fetch bank ledger:", err);
    } finally {
      setLoadingLedger(false);
    }
  };

  useEffect(() => {
    fetchLedger();
  }, [selectedBankId]);

  // Date filtering
  const { start, end } = useMemo(() => {
    const now = new Date();
    let s = new Date(now);
    let e = new Date(now);

    if (dateRange === "today") {
      s.setHours(0, 0, 0, 0);
      e.setHours(23, 59, 59, 999);
    } else if (dateRange === "yesterday") {
      s.setDate(s.getDate() - 1);
      s.setHours(0, 0, 0, 0);
      e.setDate(e.getDate() - 1);
      e.setHours(23, 59, 59, 999);
    } else if (dateRange === "thisWeek") {
      const day = now.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      s.setDate(now.getDate() + diff);
      s.setHours(0, 0, 0, 0);
      e.setDate(s.getDate() + 6);
      e.setHours(23, 59, 59, 999);
    } else if (dateRange === "thisMonth") {
      s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      e = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (dateRange === "all") {
      s = new Date(1970, 0, 1);
      e = new Date(2100, 0, 1);
    } else if (dateRange === "custom") {
      const f = customFromDate.split("-").map(Number);
      const t = customToDate.split("-").map(Number);
      s = new Date(f[0], f[1] - 1, f[2], 0, 0, 0, 0);
      e = new Date(t[0], t[1] - 1, t[2], 23, 59, 59, 999);
    }
    return { start: s, end: e };
  }, [dateRange, customFromDate, customToDate]);

  // Compute period transactions & balances
  const { periodTransactions, periodOpening, periodInflow, periodOutflow, periodClosing } = useMemo(() => {
    if (!ledgerData || !ledgerData.transactions) {
      return { 
        periodTransactions: [], 
        periodOpening: 0, 
        periodInflow: 0, 
        periodOutflow: 0, 
        periodClosing: 0 
      };
    }

    let beforeDebit = 0;
    let beforeCredit = 0;
    const filtered: any[] = [];

    ledgerData.transactions.forEach((tx: any) => {
      const d = new Date(tx.date).getTime();
      if (d < start.getTime()) {
        beforeDebit += (Number(tx.debit) || 0);
        beforeCredit += (Number(tx.credit) || 0);
      } else if (d >= start.getTime() && d <= end.getTime()) {
        filtered.push(tx);
      }
    });

    const openBal = (Number(ledgerData.opening) || 0) + beforeDebit - beforeCredit;
    let running = openBal;
    let sumInflow = 0;
    let sumOutflow = 0;

    filtered.forEach((t: any) => {
      running += (Number(t.debit) || 0) - (Number(t.credit) || 0);
      t.periodRunning = running;
      sumInflow += (Number(t.debit) || 0);
      sumOutflow += (Number(t.credit) || 0);
    });

    // Apply search filter
    const q = searchTerm.toLowerCase();
    const searched = q 
      ? filtered.filter(t => 
          (t.voucherNo || "").toLowerCase().includes(q) ||
          (t.partyName || "").toLowerCase().includes(q) ||
          (t.description || "").toLowerCase().includes(q) ||
          (t.type || "").toLowerCase().includes(q)
        )
      : filtered;

    return {
      periodTransactions: searched,
      periodOpening: openBal,
      periodInflow: sumInflow,
      periodOutflow: sumOutflow,
      periodClosing: running
    };
  }, [ledgerData, start, end, searchTerm]);

  // View Invoice directly from ledger row
  const handleViewInvoice = async (tx: any) => {
    setLoadingInvoice(true);
    try {
      const invId = tx.invoiceId || tx.docId;
      let inv: any = null;

      if (invId) {
        inv = await loadInvoiceById(invId);
      }

      if (!inv || Array.isArray(inv)) {
        // Fallback search by invoice number
        const cleanRef = String(tx.voucherNo || tx.invoiceNo || "").trim();
        const res = await fetch("/api/invoices");
        const json = await res.json();
        if (json.ok && Array.isArray(json.data)) {
          inv = json.data.find((i: any) => 
            String(i.invoiceNo || i.docNo || "").trim().toLowerCase() === cleanRef.toLowerCase()
          );
          if (inv && (inv._id || inv.id)) {
            const full = await loadInvoiceById(inv._id || inv.id);
            if (full && !Array.isArray(full)) inv = full;
          }
        }
      }

      // If invoice still has empty lines, synthesize from transaction context
      if (inv && (!inv.lines || inv.lines.length === 0)) {
        inv.lines = [
          {
            description: tx.description || "Transaction Item",
            qty: 1,
            rate: tx.debit > 0 ? tx.debit : tx.credit,
            grossAmount: tx.debit > 0 ? tx.debit : tx.credit,
            netAmount: tx.debit > 0 ? tx.debit : tx.credit
          }
        ];
      }

      if (inv) {
        setSelectedInvoice(inv);
      } else {
        // Synthesize direct transaction preview
        setSelectedInvoice({
          invoiceNo: tx.voucherNo,
          date: tx.date,
          partyName: tx.partyName || "Party",
          customerName: tx.partyName,
          status: "Posted",
          subTotal: tx.debit > 0 ? tx.debit : tx.credit,
          totalAmount: tx.debit > 0 ? tx.debit : tx.credit,
          lines: [
            {
              description: tx.description || tx.type || "Transaction Entry",
              qty: 1,
              rate: tx.debit > 0 ? tx.debit : tx.credit,
              grossAmount: tx.debit > 0 ? tx.debit : tx.credit,
              netAmount: tx.debit > 0 ? tx.debit : tx.credit
            }
          ]
        });
      }
    } catch (err) {
      console.error("Failed to load invoice:", err);
      alert("Failed to load invoice details");
    } finally {
      setLoadingInvoice(false);
    }
  };

  const fmt = (n: number) => Math.abs(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white uppercase tracking-tight flex items-center gap-2">
            <Building2 className="text-maroon-800" size={26} /> Bank Ledger (Khata)
          </h1>
          <p className="text-sm text-slate-500 font-medium">
            Complete account statement, inflows, outflows, and transaction history
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={() => setIsTransferModalOpen(true)}
            className="flex items-center gap-2 px-5 py-2.5 bg-maroon-800 text-white rounded-2xl text-xs font-black uppercase tracking-wider hover:bg-maroon-900 transition-all shadow-md shadow-maroon-800/20"
          >
            <ArrowRightLeft size={16} /> Fund Transfer
          </button>
          <button
            onClick={printPage}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-all"
          >
            <Printer size={15} /> Print
          </button>
          <button
            onClick={() => exportToExcel(periodTransactions, `${ledgerData?.bank?.name || "Bank"}_Ledger.xlsx`)}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-all"
          >
            <FileSpreadsheet size={15} /> Export Excel
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 shadow-sm flex flex-wrap gap-4 items-end">
        {/* Bank Selection */}
        <div className="flex-1 min-w-[240px]">
          <label className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-2">
            Select Bank Account
          </label>
          <select
            value={selectedBankId}
            onChange={(e) => setSelectedBankId(e.target.value)}
            className="w-full bg-slate-50 dark:bg-slate-800 border-none rounded-xl px-4 py-3 text-sm font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-maroon-800"
          >
            <option value="cash">💵 Cash in Hand (Counter)</option>
            {banks.map((b) => (
              <option key={b._id || b.id} value={b._id || b.id}>
                🏦 {b.name} ({b.accountNo ? `A/C: ${b.accountNo}` : b.branch || "Active"})
              </option>
            ))}
          </select>
        </div>

        {/* Date Range Selector */}
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-2">
            Period
          </label>
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="w-full bg-slate-50 dark:bg-slate-800 border-none rounded-xl px-4 py-3 text-sm font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-maroon-800"
          >
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="thisWeek">This Week</option>
            <option value="thisMonth">This Month</option>
            <option value="all">All Time</option>
            <option value="custom">Custom Date Range</option>
          </select>
        </div>

        {dateRange === "custom" && (
          <>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-2">From</label>
              <input
                type="date"
                value={customFromDate}
                onChange={(e) => setCustomFromDate(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border-none rounded-xl px-4 py-3 text-sm font-bold text-slate-800 dark:text-slate-100 outline-none"
              />
            </div>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-2">To</label>
              <input
                type="date"
                value={customToDate}
                onChange={(e) => setCustomToDate(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border-none rounded-xl px-4 py-3 text-sm font-bold text-slate-800 dark:text-slate-100 outline-none"
              />
            </div>
          </>
        )}

        {/* Search */}
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-2">🔍 Search Voucher / Party</label>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="text"
              placeholder="Search in ledger..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border-none rounded-xl text-sm font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-maroon-800"
            />
          </div>
        </div>
      </div>

      {loadingLedger ? (
        <div className="py-20 text-center text-slate-400 text-sm font-bold animate-pulse">
          Loading Bank Statement...
        </div>
      ) : ledgerData ? (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-slate-50 dark:bg-slate-800/50 p-5 rounded-3xl border border-slate-100 dark:border-slate-800">
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                Opening Balance
              </span>
              <p className="text-2xl font-black text-slate-900 dark:text-white">
                PKR {fmt(periodOpening)}
              </p>
              <span className="text-[10px] font-bold text-slate-400 uppercase mt-1 inline-block">
                Start of Selected Period
              </span>
            </div>

            <div className="bg-emerald-50 dark:bg-emerald-950/30 p-5 rounded-3xl border border-emerald-100 dark:border-emerald-900/40">
              <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mb-1">
                <ArrowDownLeft size={14} /> Total Inflow (Debit +)
              </span>
              <p className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
                PKR {fmt(periodInflow)}
              </p>
              <span className="text-[10px] font-bold text-emerald-600/70 uppercase mt-1 inline-block">
                Receipts, Sales & Transfers In
              </span>
            </div>

            <div className="bg-rose-50 dark:bg-rose-950/30 p-5 rounded-3xl border border-rose-100 dark:border-rose-900/40">
              <span className="text-[10px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400 flex items-center gap-1 mb-1">
                <ArrowUpRight size={14} /> Total Outflow (Credit -)
              </span>
              <p className="text-2xl font-black text-rose-700 dark:text-rose-300">
                PKR {fmt(periodOutflow)}
              </p>
              <span className="text-[10px] font-bold text-rose-600/70 uppercase mt-1 inline-block">
                Payments, Purchases & Transfers Out
              </span>
            </div>

            <div className="bg-blue-50 dark:bg-blue-950/30 p-5 rounded-3xl border border-blue-100 dark:border-blue-900/40">
              <span className="text-[10px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-400 block mb-1">
                Closing Net Balance
              </span>
              <p className="text-2xl font-black text-blue-900 dark:text-blue-200">
                PKR {fmt(periodClosing)}
              </p>
              <span className="text-[10px] font-bold text-blue-600/70 uppercase mt-1 inline-block">
                Current Available Funds
              </span>
            </div>
          </div>

          {/* Transactions Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {ledgerData.bank?.name} — Statement of Account
                </h3>
                <p className="text-xs text-slate-400 font-medium">
                  {ledgerData.bank?.accountNo ? `A/C Number: ${ledgerData.bank.accountNo} | ` : ""}
                  Title: {ledgerData.bank?.accountTitle || ledgerData.bank?.name}
                </p>
              </div>
              <span className="text-xs font-black text-slate-500 uppercase tracking-widest">
                {periodTransactions.length} Transactions
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400 font-black uppercase tracking-wider text-[10px]">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Voucher #</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Party / Account</th>
                    <th className="px-4 py-3">Description / Narration</th>
                    <th className="px-4 py-3 text-right">Inflow (Dr +)</th>
                    <th className="px-4 py-3 text-right">Outflow (Cr -)</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-bold text-slate-700 dark:text-slate-300">
                  {periodTransactions.length > 0 ? (
                    periodTransactions.map((tx: any, idx: number) => {
                      const isInvoice = tx.isInvoice || (tx.voucherNo && (tx.voucherNo.startsWith("SI-") || tx.voucherNo.startsWith("PI-") || tx.voucherNo.startsWith("POS-")));
                      const isReceipt = tx.type?.includes("Receipt") || (tx.voucherNo && (tx.voucherNo.startsWith("BRV-") || tx.voucherNo.startsWith("CRV-")));
                      const isPayment = tx.type?.includes("Payment") || (tx.voucherNo && (tx.voucherNo.startsWith("BPV-") || tx.voucherNo.startsWith("CPV-")));

                      return (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                          <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                            {new Date(tx.date).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "2-digit" }).replace(/\//g, "-")}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap font-black text-blue-600">
                            {isInvoice ? (
                              <button
                                onClick={() => handleViewInvoice(tx)}
                                className="hover:underline text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer font-black"
                              >
                                {tx.voucherNo}
                              </button>
                            ) : (
                              tx.voucherNo
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${
                              tx.type?.includes("Sale") ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400" :
                              tx.type?.includes("Payment") ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400" :
                              tx.type?.includes("Transfer") ? "bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400" :
                              "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            }`}>
                              {tx.type}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-900 dark:text-white font-bold whitespace-nowrap">
                            {tx.partyName || "General Counter"}
                          </td>
                          <td className="px-4 py-3 text-slate-500 font-sans font-medium min-w-[220px]">
                            {tx.description}
                          </td>
                          <td className="px-4 py-3 text-right text-emerald-600 whitespace-nowrap font-black">
                            {tx.debit > 0 ? `PKR ${fmt(tx.debit)}` : "-"}
                          </td>
                          <td className="px-4 py-3 text-right text-rose-600 whitespace-nowrap font-black">
                            {tx.credit > 0 ? `PKR ${fmt(tx.credit)}` : "-"}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-900 dark:text-white font-black whitespace-nowrap">
                            PKR {fmt(tx.periodRunning)}
                          </td>
                          <td className="px-4 py-3 text-center whitespace-nowrap">
                            {isInvoice ? (
                              <button
                                onClick={() => handleViewInvoice(tx)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-maroon-800 text-white rounded-lg text-[10px] font-bold hover:bg-maroon-900 transition-all cursor-pointer shadow-sm"
                                title="View Complete Invoice Details"
                              >
                                <Eye size={12} /> View Invoice
                              </button>
                            ) : isReceipt || isPayment ? (
                              <button
                                onClick={() => handleViewInvoice(tx)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-700 text-white rounded-lg text-[10px] font-bold hover:bg-slate-800 transition-all cursor-pointer shadow-sm"
                                title="View Voucher Details"
                              >
                                <Eye size={12} /> View Voucher
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={9} className="px-4 py-16 text-center text-slate-400 font-bold uppercase tracking-widest text-xs">
                        No transactions recorded for this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}

      {/* Direct Invoice / Transaction View Modal */}
      {selectedInvoice && (() => {
        const invLines = Array.isArray(selectedInvoice.lines) && selectedInvoice.lines.length > 0
          ? selectedInvoice.lines
          : Array.isArray(selectedInvoice.items) && selectedInvoice.items.length > 0
          ? selectedInvoice.items
          : [];

        const rawDate = selectedInvoice.date || selectedInvoice.createdAt;
        let dateStr = "-";
        if (rawDate) {
          try {
            const d = new Date(rawDate);
            dateStr = isNaN(d.getTime()) ? "-" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-");
          } catch {
            dateStr = "-";
          }
        }

        const partyName = 
          (typeof selectedInvoice.partyId === "object" && selectedInvoice.partyId !== null ? (selectedInvoice.partyId.companyName || selectedInvoice.partyId.name) : null) ||
          selectedInvoice.partyName ||
          selectedInvoice.customerName ||
          selectedInvoice.vendorName ||
          (typeof selectedInvoice.partyId === "string" && selectedInvoice.partyId ? selectedInvoice.partyId : "Walk-in (Cash) Customer");

        const totalGross = Number(selectedInvoice.subTotal !== undefined ? selectedInvoice.subTotal : (selectedInvoice.grossAmount !== undefined ? selectedInvoice.grossAmount : (selectedInvoice.totalAmount || selectedInvoice.total || 0)));
        const totalDiscount = Number(selectedInvoice.discountAmount !== undefined ? selectedInvoice.discountAmount : (selectedInvoice.discount || 0));
        const grandTotal = Number(selectedInvoice.totalAmount !== undefined ? selectedInvoice.totalAmount : (selectedInvoice.total || 0));

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm no-print">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-[2rem] w-full max-w-4xl max-h-[85vh] overflow-y-auto shadow-2xl flex flex-col relative">
              
              {/* Modal Header */}
              <div className="px-6 sm:px-8 py-4 sm:py-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 z-10">
                <div>
                  <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">Transaction Invoice</span>
                  <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-1 flex items-center gap-2">
                    {selectedInvoice.invoiceNo || selectedInvoice.docNo || "Invoice Details"}
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200/50">
                      {selectedInvoice.status || "Posted"}
                    </span>
                  </h3>
                </div>
                <button 
                  onClick={() => setSelectedInvoice(null)}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-full border border-slate-200 dark:border-slate-800 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-800 transition-all font-bold text-slate-500 dark:text-slate-400 text-sm cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-4 sm:p-8 space-y-6">
                {/* Billing Info */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6 bg-slate-50 dark:bg-slate-800/40 p-4 sm:p-6 rounded-2xl border border-slate-100 dark:border-slate-800">
                  <div className="space-y-1">
                    <p className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Party Name</p>
                    <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      {partyName}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Transaction Date</p>
                    <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      {dateStr}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Reference / Slip</p>
                    <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{selectedInvoice.reference || selectedInvoice.linkedRef || "-"}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Payment Channel</p>
                    <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      {selectedInvoice.paymentMethod || "Bank"} {selectedInvoice.bankName ? `(${selectedInvoice.bankName})` : ""}
                    </p>
                  </div>
                </div>

                {/* Items List Table */}
                <div className="space-y-2">
                  <h4 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                    Items / Line Items ({invLines.length})
                  </h4>
                  <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-4 py-2.5 text-[9px] font-black text-slate-400 uppercase tracking-widest">Item Description</th>
                          <th className="px-4 py-2.5 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Qty</th>
                          <th className="px-4 py-2.5 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Rate</th>
                          <th className="px-4 py-2.5 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Gross Amount</th>
                          <th className="px-4 py-2.5 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Net Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {invLines.map((line: any, idx: number) => {
                          const itemName = line.description || line.itemName || line.name || "Transaction Item";
                          const lineQty = Number(line.cartons ?? line.qty ?? line.quantity ?? 1);
                          const rate = Number(line.rate || line.ratePerCarton || line.unitPrice || line.price || 0);
                          const gross = Number(line.grossAmount !== undefined ? line.grossAmount : (lineQty * rate));
                          const net = Number(line.netAmount !== undefined ? line.netAmount : (line.total !== undefined ? line.total : gross));

                          return (
                            <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 text-xs transition-colors">
                              <td className="px-4 py-3">
                                <p className="font-bold text-slate-950 dark:text-white uppercase">{itemName}</p>
                              </td>
                              <td className="px-4 py-3 text-right font-black text-slate-800 dark:text-slate-200">
                                {lineQty.toFixed(2)}
                              </td>
                              <td className="px-4 py-3 text-right font-medium text-slate-600 dark:text-slate-300">
                                Rs. {rate.toLocaleString()}
                              </td>
                              <td className="px-4 py-3 text-right font-medium text-slate-600 dark:text-slate-300">
                                Rs. {gross.toLocaleString()}
                              </td>
                              <td className="px-4 py-3 text-right font-black text-slate-950 dark:text-white">
                                Rs. {net.toLocaleString()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Financial Totals */}
                <div className="flex flex-col items-end pt-4 border-t border-slate-100 dark:border-slate-800 gap-2">
                  <div className="flex justify-between w-64 text-xs">
                    <span className="font-medium text-slate-400">Total Gross:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">Rs. {totalGross.toLocaleString()}</span>
                  </div>
                  {totalDiscount > 0 && (
                    <div className="flex justify-between w-64 text-xs">
                      <span className="font-medium text-slate-400">Discount:</span>
                      <span className="font-bold text-rose-600">Rs. {totalDiscount.toLocaleString()}</span>
                    </div>
                  )}
                  <div className="flex justify-between w-64 text-sm border-t border-slate-200 dark:border-slate-800 pt-2 font-black">
                    <span className="text-slate-800 dark:text-white">Grand Total:</span>
                    <span className="text-blue-700 dark:text-blue-400">Rs. {grandTotal.toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-6 sm:px-8 py-4 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2 sticky bottom-0 bg-white dark:bg-slate-900">
                <button 
                  onClick={() => setSelectedInvoice(null)}
                  className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-all cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Fund Transfer Modal */}
      <FundTransferModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        onSuccess={() => {
          fetchLedger();
        }}
        defaultFromAccountId={selectedBankId}
      />
    </div>
  );
}
