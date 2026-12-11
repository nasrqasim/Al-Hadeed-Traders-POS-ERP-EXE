"use client";

import ERPReportLayout from "@/components/erp/reports/ERPReportLayout";
import { Download, Printer, Play, Users, DollarSign, ArrowUpRight, ArrowDownRight, Search, FileSpreadsheet } from "lucide-react";
import { exportToExcel, printPage } from "@/lib/excel";
import { useState, useEffect } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, Legend } from 'recharts';
import CustomerProfileHistory from "@/components/erp/maintain/CustomerProfileHistory";
import CategoryManagementModal from "@/components/erp/maintain/CategoryManagementModal";
import { calculateCustomerBalance } from "@/lib/centralizedBalanceService";
import { Settings } from "lucide-react";

function formatBalance(val: number) {
  if (val > 0) return { text: `Rs. ${val.toLocaleString()}`, label: "(Debit)", color: "text-rose-600" };
  if (val < 0) return { text: `Rs. ${Math.abs(val).toLocaleString()}`, label: "(Credit)", color: "text-emerald-600" };
  return { text: "Rs. 0", label: "", color: "text-slate-500" };
}

export default function CustomerBalancesReportPage() {
  const [data, setData] = useState<any[]>([]);
  const [filteredData, setFilteredData] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [shopProfile, setShopProfile] = useState<any>(null);

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [rawParties, setRawParties] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [cashReceipts, setCashReceipts] = useState<any[]>([]);
  const [bankReceipts, setBankReceipts] = useState<any[]>([]);
  const [cashPayments, setCashPayments] = useState<any[]>([]);
  const [bankPayments, setBankPayments] = useState<any[]>([]);

  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [selectedCustomerFilter, setSelectedCustomerFilter] = useState<string>("All");
  const [selectedRegion, setSelectedRegion] = useState<string>("All");
  const [selectedArea, setSelectedArea] = useState<string>("All");
  const [minBalance, setMinBalance] = useState<string>("");
  const [balanceTypeFilter, setBalanceTypeFilter] = useState<string>("All");
  const [categories, setCategories] = useState<string[]>([]);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);

  const fetchCategories = async () => {
    try {
      const res = await fetch("/api/categories?type=customer&t=" + Date.now());
      const json = await res.json();
      if (json.ok && Array.isArray(json.data)) {
        setCategories(json.data.map((c: any) => c.name));
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchCategories();
  }, []);

  useEffect(() => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    setFromDate(`${year}-${month}-01`);
    setToDate(`${year}-${month}-${day}`);
  }, []);

  useEffect(() => {
    async function fetchShop() {
      try {
        const res = await fetch("/api/shop-profile");
        const json = await res.json();
        if (json.ok) setShopProfile(json.data);
      } catch (err) {
        console.error("Error fetching shop profile:", err);
      }
    }
    fetchShop();
  }, []);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [partiesRes, invoicesRes, cashReceiptsRes, bankReceiptsRes, cashPaymentsRes, bankPaymentsRes] = await Promise.all([
        fetch('/api/parties?type=customer', { cache: 'no-store' }),
        fetch('/api/invoices', { cache: 'no-store' }),
        fetch('/api/cash-receipts', { cache: 'no-store' }),
        fetch('/api/bank-receipts', { cache: 'no-store' }),
        fetch('/api/cash-payments', { cache: 'no-store' }),
        fetch('/api/bank-payments', { cache: 'no-store' })
      ]);

        const [partiesJson, invoicesJson, cashReceiptsJson, bankReceiptsJson, cashPaymentsJson, bankPaymentsJson] = await Promise.all([
          partiesRes.json(),
          invoicesRes.json(),
          cashReceiptsRes.json(),
          bankReceiptsRes.json(),
          cashPaymentsRes.json(),
          bankPaymentsRes.json()
        ]);

        const rawList = partiesJson.ok ? partiesJson.data : (Array.isArray(partiesJson) ? partiesJson : []);
        // Walk-in / cash counter customer has no credit balance/khata; exclude from balances
        const partiesList = rawList.filter((p: any) => {
          const n = (p.name || p.companyName || "").toLowerCase();
          return !n.includes("walk-in") && !n.includes("walking") && !n.includes("walk in");
        });
        const invoicesList = invoicesJson.ok ? invoicesJson.data : (Array.isArray(invoicesJson) ? invoicesJson : []);
        const cashReceiptsList = cashReceiptsJson.ok ? cashReceiptsJson.data : (Array.isArray(cashReceiptsJson) ? cashReceiptsJson : []);
        const bankReceiptsList = bankReceiptsJson.ok ? bankReceiptsJson.data : (Array.isArray(bankReceiptsJson) ? bankReceiptsJson : []);
        const cashPaymentsList = cashPaymentsJson.ok ? cashPaymentsJson.data : (Array.isArray(cashPaymentsJson) ? cashPaymentsJson : []);
        const bankPaymentsList = bankPaymentsJson.ok ? bankPaymentsJson.data : (Array.isArray(bankPaymentsJson) ? bankPaymentsJson : []);

        setRawParties(partiesList);
        setInvoices(invoicesList);
        setCashReceipts(cashReceiptsList);
        setBankReceipts(bankReceiptsList);
        setCashPayments(cashPaymentsList);
        setBankPayments(bankPaymentsList);
      } catch (error) {
        console.error("Error fetching customer balances:", error);
      } finally {
        setIsLoading(false);
      }
    };

    useEffect(() => {
      fetchData();
    }, []);

  useEffect(() => {
    if (rawParties.length === 0) return;

    const startRange = fromDate ? new Date(fromDate) : new Date("2000-01-01");
    const endRange = toDate ? new Date(toDate) : new Date("2100-01-01");
    endRange.setHours(23, 59, 59, 999);

    const result = rawParties.map((p: any) => {
      const partyId = p._id || p.id;
      const calc = calculateCustomerBalance(p, invoices, cashReceipts, bankReceipts, cashPayments, bankPayments);

      let opening = (Number(p.openingBalance) || 0) + (Number(p.manualDebit) || 0) - (Number(p.manualCredit) || 0);
      let debit = 0;
      let credit = 0;

      calc.txs.forEach((t) => {
        const tMs = t.date.getTime();
        if (tMs < startRange.getTime()) {
          opening += t.debit - t.credit;
        } else if (tMs >= startRange.getTime() && tMs <= endRange.getTime()) {
          debit += t.debit;
          credit += t.credit;
        }
      });

      const closing = opening + debit - credit;

      return {
        id: partyId,
        customer: p.name || p.companyName || "Unknown",
        region: p.region || "-",
        area: p.area || "-",
        city: p.city || "-",
        opening,
        debit,
        credit,
        closing,
        rawParty: p
      };
    });

    setData(result);
  }, [rawParties, invoices, cashReceipts, bankReceipts, cashPayments, bankPayments, fromDate, toDate]);

  const regions = Array.from(new Set(rawParties.map((p: any) => p.region || p.city).filter(Boolean))).sort() as string[];
  const areas = Array.from(new Set(rawParties.map((p: any) => p.area || p.address).filter(Boolean))).sort() as string[];

  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    let result = data;

    if (selectedCategory !== "All") {
      result = result.filter(r => {
        const cat = (r.rawParty?.category || "").toLowerCase().trim();
        const sel = selectedCategory.toLowerCase().trim();
        if (sel === "credit customer") {
          return cat.includes("credit");
        }
        if (sel === "cash customer") {
          return cat === "cash customer";
        }
        return cat === sel;
      });
    }

    if (selectedCustomerFilter !== "All") {
      result = result.filter(r => r.id === selectedCustomerFilter || r.rawParty?._id === selectedCustomerFilter);
    }

    if (selectedRegion !== "All") {
      result = result.filter(r => 
        (r.region || "").toLowerCase() === selectedRegion.toLowerCase() || 
        (r.city || "").toLowerCase() === selectedRegion.toLowerCase() ||
        (r.rawParty?.city || "").toLowerCase() === selectedRegion.toLowerCase()
      );
    }

    if (selectedArea !== "All") {
      result = result.filter(r => 
        (r.area || "").toLowerCase() === selectedArea.toLowerCase() || 
        String(r.rawParty?.address || "").toLowerCase().includes(selectedArea.toLowerCase())
      );
    }

    if (minBalance !== "" && !isNaN(Number(minBalance))) {
      const minVal = Number(minBalance);
      result = result.filter(r => Math.abs(r.closing) >= minVal);
    }

    if (balanceTypeFilter === "receivable") {
      result = result.filter(r => r.closing > 0);
    } else if (balanceTypeFilter === "payable") {
      result = result.filter(r => r.closing < 0);
    } else if (balanceTypeFilter === "zero") {
      result = result.filter(r => r.closing === 0);
    }

    if (q) {
      result = result.filter((r) =>
        String(r.customer || "").toLowerCase().includes(q) ||
        String(r.region || "").toLowerCase().includes(q) ||
        String(r.area || "").toLowerCase().includes(q) ||
        String(r.city || "").toLowerCase().includes(q)
      );
    }
    setFilteredData(result);
  }, [searchQuery, selectedCategory, selectedCustomerFilter, selectedRegion, selectedArea, minBalance, balanceTypeFilter, data]);

  const totalDebit = filteredData.reduce((s, r) => s + r.debit, 0);
  const totalCredit = filteredData.reduce((s, r) => s + r.credit, 0);
  const totalClosing = filteredData.reduce((s, r) => s + r.closing, 0);

  const closingFmt = formatBalance(totalClosing);

  const stats = [
    { title: "Customers with Balance", value: filteredData.length.toString(), icon: Users, iconColor: "text-rose-600", iconBg: "bg-rose-50" },
    { title: "Total Receivable", value: closingFmt.text, icon: DollarSign, iconColor: "text-blue-600", iconBg: "bg-blue-50", valueColor: closingFmt.color },
    { title: "Total Debit", value: `Rs. ${totalDebit.toLocaleString()}`, icon: ArrowUpRight, iconColor: "text-emerald-600", iconBg: "bg-emerald-50", iconLabel: "Dr" },
    { title: "Total Credit", value: `Rs. ${totalCredit.toLocaleString()}`, icon: ArrowDownRight, iconColor: "text-rose-600", iconBg: "bg-rose-50", iconLabel: "Cr" },
  ];

  const Filters = (
    <div className="flex flex-col md:flex-row justify-between items-end gap-4 w-full">
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 w-full">
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Financial Year</label>
          <select className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20">
            <option>Financial Year 2025-26...</option>
          </select>
        </div>
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Date From</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20" />
        </div>
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Date To</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20" />
        </div>
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Customer</label>
          <select
            value={selectedCustomerFilter}
            onChange={(e) => setSelectedCustomerFilter(e.target.value)}
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20"
          >
            <option value="All">All Customers</option>
            {rawParties.map((p: any) => (
              <option key={p._id || p.id} value={p._id || p.id}>
                {p.name || p.companyName}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Region</label>
          <select 
            value={selectedRegion} 
            onChange={(e) => setSelectedRegion(e.target.value)}
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20"
          >
            <option value="All">All Regions ({regions.length})</option>
            {regions.map((reg) => (
              <option key={reg} value={reg}>{reg}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Area</label>
          <select 
            value={selectedArea} 
            onChange={(e) => setSelectedArea(e.target.value)}
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20"
          >
            <option value="All">All Areas ({areas.length})</option>
            {areas.map((ar) => (
              <option key={ar} value={ar}>{ar}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1 lg:col-span-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Min Balance</label>
          <input 
            type="number" 
            placeholder="Min Rs..." 
            value={minBalance}
            onChange={(e) => setMinBalance(e.target.value)}
            className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/20" 
          />
        </div>
        <div className="space-y-1 lg:col-span-3 xl:col-span-1">
          <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">🔍 Search Customer</label>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={12} />
            <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search customer name..." className="w-full pl-7 pr-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-maroon-800/10 font-medium transition-all" />
          </div>
        </div>
      </div>
      
      <div className="flex gap-2 shrink-0">
        <button onClick={() => exportToExcel(filteredData, "CustomerBalances.csv")} className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-center gap-1.5">
          <Download size={14} /> CSV
        </button>
        <button onClick={printPage} className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-center gap-1.5">
          <Printer size={14} /> Print
        </button>
        <button 
          onClick={fetchData} 
          disabled={isLoading}
          className="px-3.5 py-2 bg-maroon-800 text-white rounded-lg text-[10px] font-bold hover:bg-maroon-900 flex items-center justify-center gap-1.5 shadow-sm shadow-maroon-900/20 disabled:opacity-50 cursor-pointer"
        >
          <Play size={14} className={isLoading ? "animate-spin" : ""} /> {isLoading ? "Fetching..." : "Generate"}
        </button>
      </div>
    </div>
  );

  const barData = filteredData.slice(0, 10).map(r => ({ name: r.customer, balance: r.closing }));

  if (selectedCustomer) {
    return (
      <div className="p-6">
        <CustomerProfileHistory 
          customer={selectedCustomer}
          onBack={() => setSelectedCustomer(null)}
          shopProfile={shopProfile}
        />
      </div>
    );
  }

  return (
    <ERPReportLayout
      title="Customer Balances"
      description="Real-time balances of all customer accounts from Party ledger."
      stats={stats}
      filters={Filters}
      actions={[
        { label: "Print Balances", onClick: printPage, icon: Printer },
        { label: "Export Excel", onClick: () => exportToExcel(filteredData, "CustomerBalances.xlsx"), icon: FileSpreadsheet },
      ]}
    >
      <div className="space-y-6">
        {/* Category Filter Buttons */}
        <div className="no-print bg-slate-50 dark:bg-slate-800/40 rounded-[2rem] p-4 border border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 items-center mx-4">
          <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mr-2">Categories:</span>
          {["All", ...categories].map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-full text-[10px] font-bold transition-all ${
                selectedCategory === cat
                  ? "bg-maroon-800 text-white shadow-sm shadow-maroon-800/20"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
              }`}
            >
              {cat}
            </button>
          ))}

          <button
            onClick={() => setIsCategoryModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-dashed border-maroon-800/40 text-maroon-800 dark:text-rose-400 hover:bg-maroon-50 dark:hover:bg-maroon-950/30 rounded-full text-[10px] font-bold transition-all ml-auto shadow-sm"
            title="Manage Customer Categories"
          >
            <Settings size={12} />
            <span>Manage Categories</span>
          </button>
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400">
            <div className="w-8 h-8 border-4 border-maroon-800 border-t-transparent rounded-full animate-spin mb-4"></div>
            <p className="text-sm font-bold">Fetching live customer balances...</p>
          </div>
        ) : data.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-800/50 mx-4">
            <Users size={48} className="mb-4 opacity-30" />
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">No customer balances found for the selected criteria</p>
          </div>
        ) : (
          <>
            <div className="px-4">
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-left border-collapse min-w-max">
                  <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-8">#</th>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest cursor-pointer hover:text-slate-600">CUSTOMER ↑</th>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">REGION</th>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">AREA</th>
                      <th className="px-4 py-3 text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-right">OPENING</th>
                      <th className="px-4 py-3 text-[9px] font-black text-emerald-600 uppercase tracking-widest text-right">DEBIT</th>
                      <th className="px-4 py-3 text-[9px] font-black text-rose-600 uppercase tracking-widest text-right">CREDIT</th>
                      <th className="px-4 py-3 text-[9px] font-black text-blue-600 uppercase tracking-widest text-right">CLOSING</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredData.map((row: any, i: number) => {
                      const bal = formatBalance(row.closing);
                      return (
                        <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                          <td className="px-4 py-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">{i + 1}</td>
                          <td 
                            onClick={() => setSelectedCustomer(row.rawParty)}
                            className="px-4 py-3 text-[11px] font-bold text-blue-600 cursor-pointer hover:underline uppercase"
                          >
                            {row.customer}
                          </td>
                          <td className="px-4 py-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">{row.region}</td>
                          <td className="px-4 py-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">{row.area}</td>
                          <td className="px-4 py-3 text-[11px] font-medium text-slate-500 dark:text-slate-400 text-right">
                            {row.opening > 0 ? `+Rs. ${row.opening.toLocaleString()}` : row.opening < 0 ? `-Rs. ${Math.abs(row.opening).toLocaleString()}` : "Rs. 0"}
                          </td>
                          <td className="px-4 py-3 text-[11px] font-medium text-emerald-600 text-right">
                            {row.debit !== 0 ? `+Rs. ${row.debit.toLocaleString()}` : "Rs. 0"}
                          </td>
                          <td className="px-4 py-3 text-[11px] font-medium text-rose-600 text-right">
                            {row.credit !== 0 ? `-Rs. ${row.credit.toLocaleString()}` : "Rs. 0"}
                          </td>
                          <td className={`px-4 py-3 text-[11px] font-black text-right ${bal.color}`}>
                            {Math.abs(row.closing).toLocaleString()}
                            {bal.label && <span className="ml-1 text-[9px] font-bold opacity-70">{bal.label}</span>}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-slate-50 dark:bg-slate-800/50 font-black">
                      <td colSpan={4} className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-slate-800 dark:text-slate-100">Grand Total</td>
                      <td className="px-4 py-3 text-[11px] text-right text-slate-800 dark:text-slate-100">{filteredData.reduce((s, r) => s + r.opening, 0).toLocaleString()}</td>
                      <td className="px-4 py-3 text-[11px] text-right text-emerald-600">+Rs. {totalDebit.toLocaleString()}</td>
                      <td className="px-4 py-3 text-[11px] text-right text-rose-600">-Rs. {totalCredit.toLocaleString()}</td>
                      <td className={`px-4 py-3 text-[11px] text-right ${closingFmt.color}`}>
                        {Math.abs(totalClosing).toLocaleString()}
                        {closingFmt.label && <span className="ml-1 text-[9px] font-bold opacity-70">{closingFmt.label}</span>}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 p-4">
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-sm">
                <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 mb-6">Top Customer Balances</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={barData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="name" tick={{fontSize: 10}} />
                      <YAxis tick={{fontSize: 10}} />
                      <RechartsTooltip formatter={(value) => `Rs.${value}`} />
                      <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '10px' }}/>
                      <Bar dataKey="balance" name="Closing Balance" fill="#3b82f6" barSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <CategoryManagementModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        type="customer"
        title="Manage Customer Categories"
        onCategoriesUpdated={() => {
          fetchCategories();
        }}
      />
    </ERPReportLayout>
  );
}
