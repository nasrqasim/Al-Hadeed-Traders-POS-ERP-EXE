"use client";

import { useState, useEffect, useCallback } from "react";
import SaleInvoiceForm from "@/components/sales/SaleInvoiceForm";
import SaleInvoiceDetails from "@/components/sales/SaleInvoiceDetails";
import ERPPageHeader from "@/components/erp/ui/ERPPageHeader";
import WhatsAppShareModal from "@/components/erp/whatsapp/WhatsAppShareModal";
import { Plus, Search, Filter, Eye, Edit, Trash2, FileText, CheckCircle2, CreditCard, Clock, Printer, FileSpreadsheet, Upload, MessageCircle, ChevronLeft, ChevronRight } from "lucide-react";
import { exportToExcel, printPage } from "@/lib/excel";
import { compareInvoicesDesc } from "@/lib/invoiceSort";
import { getInvoicePaymentMode, isInvoiceFullyPaid } from "@/lib/invoicePayment";

function safeFormatDate(d: any): string {
  if (!d) return "-";
  try {
    const dateObj = typeof d === "object" && (d.seconds || d._seconds)
      ? new Date((d.seconds || d._seconds) * 1000)
      : new Date(d);
    return isNaN(dateObj.getTime()) ? "-" : dateObj.toLocaleDateString();
  } catch {
    return "-";
  }
}

export default function SaleInvoicePage() {
  const [showForm, setShowForm] = useState(false);
  const [viewOrder, setViewOrder] = useState<any | null>(null);
  const [editOrder, setEditOrder] = useState<any | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [invoices, setInvoices] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState({ totalCount: 0, paidCount: 0, postedCount: 0, draftCount: 0 });

  const [banksMap, setBanksMap] = useState<Record<string, string>>({});
  const [partiesMap, setPartiesMap] = useState<Record<string, any>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [waParty, setWaParty] = useState<any>(null);
  const [waDocData, setWaDocData] = useState<any>(null);
  const [shopProfile, setShopProfile] = useState<any>(null);

  // Debounce search so typing never triggers redundant Firebase API calls
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [filterDate, statusFilter, pageSize]);

  // One-time load for banks, parties & shop profile
  useEffect(() => {
    Promise.all([
      fetch("/api/banks").then(r => r.json()).catch(() => ({})),
      fetch("/api/parties?type=customer").then(r => r.json()).catch(() => ({})),
      fetch("/api/shop-profile").then(r => r.json()).catch(() => ({})),
    ]).then(([banksJson, partiesJson, shopJson]) => {
      if (banksJson?.ok && Array.isArray(banksJson.data)) {
        const bMap: Record<string, string> = {};
        banksJson.data.forEach((b: any) => {
          bMap[String(b._id || b.id)] = b.name || b.bankName || "Bank";
        });
        setBanksMap(bMap);
      }
      if (partiesJson?.ok && Array.isArray(partiesJson.data)) {
        const pMap: Record<string, any> = {};
        partiesJson.data.forEach((p: any) => {
          pMap[String(p._id || p.id)] = p;
        });
        setPartiesMap(pMap);
      }
      if (shopJson?.ok) {
        setShopProfile(shopJson.data);
      }
    });
  }, []);

  const fetchInvoices = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        type: "sale",
        paginated: "1",
        page: String(page),
        limit: String(pageSize),
      });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (statusFilter) params.set("status", statusFilter);
      if (filterDate) params.set("date", filterDate);

      const invRes = await fetch(`/api/invoices?${params.toString()}`, { cache: "no-store" });
      const json = await invRes.json();
      if (json.ok && json.data) {
        if (Array.isArray(json.data.items)) {
          setInvoices([...json.data.items].sort(compareInvoicesDesc));
          setTotalFiltered(Number(json.data.total) || 0);
          setTotalPages(Math.max(1, Number(json.data.totalPages) || 1));
          if (json.data.summary) setSummary(json.data.summary);
        } else if (Array.isArray(json.data)) {
          const sorted = [...json.data].sort(compareInvoicesDesc);
          setInvoices(sorted.slice(0, pageSize));
          setTotalFiltered(sorted.length);
          setTotalPages(Math.max(1, Math.ceil(sorted.length / pageSize)));
          setSummary({
            totalCount: sorted.length,
            paidCount: sorted.filter(isInvoiceFullyPaid).length,
            postedCount: sorted.filter(i => i.status?.toLowerCase() === "posted").length,
            draftCount: sorted.filter(i => i.status?.toLowerCase() === "draft").length,
          });
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, debouncedSearch, statusFilter, filterDate]);

  useEffect(() => {
    if (!showForm) {
      fetchInvoices();
    }
    const onRemoteSync = (e: Event) => {
      if (showForm) return;
      const cols: string[] = (e as CustomEvent)?.detail?.collections || [];
      if (cols.length === 0 || cols.includes("invoices") || cols.includes("parties")) {
        fetchInvoices();
      }
    };
    window.addEventListener("erp-remote-data-updated", onRemoteSync);
    return () => window.removeEventListener("erp-remote-data-updated", onRemoteSync);
  }, [showForm, fetchInvoices]);

  const handleSaveSuccess = (savedInv: any) => {
    if (!savedInv) return;
    setInvoices(prev => {
      const filtered = prev.filter(inv => String(inv._id || inv.id) !== String(savedInv._id || savedInv.id));
      return [savedInv, ...filtered].sort(compareInvoicesDesc).slice(0, pageSize);
    });
    // Refresh customer balance map if a registered customer invoice was saved
    const rawPid = String(savedInv.partyId?._id || savedInv.partyId?.id || savedInv.partyId || "");
    if (rawPid && !rawPid.toLowerCase().includes("walk")) {
      fetch(`/api/parties/${rawPid}`, { cache: "no-store" })
        .then(r => r.json())
        .then(j => {
          if (j?.ok && j.data) {
            setPartiesMap(prev => ({ ...prev, [rawPid]: j.data }));
          }
        })
        .catch(() => {});
    }
  };

  const handleExportAll = async () => {
    try {
      const res = await fetch("/api/invoices?type=sale", { cache: "no-store" });
      const json = await res.json();
      if (json.ok && Array.isArray(json.data)) {
        exportToExcel(json.data, "SaleInvoices.xlsx");
      } else {
        exportToExcel(invoices, "SaleInvoices.xlsx");
      }
    } catch {
      exportToExcel(invoices, "SaleInvoices.xlsx");
    }
  };

  const deleteInvoice = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this invoice?")) return;
    try {
      const res = await fetch(`/api/invoices/${id}`, { method: "DELETE" });
      if (res.ok) {
        setInvoices(prev => prev.filter(i => i._id !== id));
        setSummary(prev => ({ ...prev, totalCount: Math.max(0, prev.totalCount - 1) }));
        setTotalFiltered(prev => Math.max(0, prev - 1));
      } else {
        window.alert("Failed to delete");
      }
    } catch (e) { console.error(e); }
  };

  if (showForm) {
    return <SaleInvoiceForm 
      onClose={() => {
        setShowForm(false);
        setEditOrder(null);
      }} 
      initialData={editOrder}
      onSaveSuccess={handleSaveSuccess}
    />;
  }

  if (viewOrder) {
    return (
      <SaleInvoiceDetails 
        invoice={viewOrder} 
        onClose={() => setViewOrder(null)} 
        onEdit={() => {
          setEditOrder(viewOrder);
          setShowForm(true);
          setViewOrder(null);
        }} 
      />
    );
  }

  const pageOffset = (page - 1) * pageSize;

  return (
    <div className="space-y-6">
      <ERPPageHeader
        title="Sale Invoice"
        description="Manage customer invoices and track payments."
        actions={[
          { label: "Import", onClick: () => window.location.href = "/ai-studio", icon: Upload },
          { label: "Print", onClick: printPage, icon: Printer },
          { label: "Export Excel", onClick: handleExportAll, icon: FileSpreadsheet },
        ]}
      />

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-maroon-50 text-maroon-800 rounded-xl flex items-center justify-center">
            <FileText size={24} />
          </div>
          <div>
            <p className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Total Invoices</p>
            <h4 className="text-2xl font-black text-slate-900 dark:text-white">{summary.totalCount}</h4>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center">
            <CheckCircle2 size={24} />
          </div>
          <div>
            <p className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Fully Paid</p>
            <h4 className="text-2xl font-black text-slate-900 dark:text-white">{summary.paidCount}</h4>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center">
            <CreditCard size={24} />
          </div>
          <div>
            <p className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Posted</p>
            <h4 className="text-2xl font-black text-slate-900 dark:text-white">{summary.postedCount}</h4>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-orange-50 text-orange-600 rounded-xl flex items-center justify-center">
            <Clock size={24} />
          </div>
          <div>
            <p className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Drafts</p>
            <h4 className="text-2xl font-black text-slate-900 dark:text-white">{summary.draftCount}</h4>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {/* Filters */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row gap-4 items-end justify-between bg-slate-50 dark:bg-slate-800/50">
          <div className="w-full md:w-96 space-y-1">
            <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">🔍 Search Invoice / Customer</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                type="text"
                placeholder="Search by invoice#, customer, vehicle no, reference..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-maroon-800/10 transition-all font-medium"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            <input 
              type="date" 
              value={filterDate} 
              onChange={(e) => setFilterDate(e.target.value)} 
              className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/10 transition-all"
            />
            <select 
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-maroon-800/10 transition-all flex-1 md:flex-none"
            >
              <option value="">All Status</option>
              <option value="Draft">Draft</option>
              <option value="Posted">Posted</option>
              <option value="Paid">Paid</option>
            </select>
            <button 
              onClick={() => setShowForm(true)}
              className="flex items-center gap-2 px-6 py-2 bg-maroon-800 text-white rounded-lg text-sm font-bold hover:bg-maroon-900 transition-all shadow-lg shadow-maroon-800/20"
            >
              <Plus size={18} />
              New Invoice
            </button>
            <button className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 dark:bg-slate-800 rounded-lg transition-colors border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <Filter size={18} />
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest w-12">#</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Invoice #</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Date</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Customer</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Vehicle No</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">KMs (S/E/R)</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Oil Limit</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Bank</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Remarks</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Total</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Balance</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Status</th>
                <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center w-20">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {isLoading ? (
                <tr>
                  <td colSpan={13} className="px-6 py-12 text-center text-slate-400 font-bold text-sm">
                    Loading invoices...
                  </td>
                </tr>
              ) : invoices.length > 0 ? (
                invoices.map((inv, i) => (
                  <tr key={inv._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors group text-[11px]">
                    <td className="px-6 py-4 text-slate-500 font-medium">{pageOffset + i + 1}</td>
                    <td className="px-6 py-4">
                      <span className="font-bold text-slate-900 group-hover:text-maroon-800 transition-colors">{inv.invoiceNo}</span>
                      {inv.reference && <span className="block text-[9px] text-maroon-600 mt-1">Ref: {inv.reference}</span>}
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-bold text-slate-600">{safeFormatDate(inv.date)}</span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-bold text-slate-700">{
                        (typeof inv.partyId === "object" ? (inv.partyId?.companyName || inv.partyId?.name) : "") ||
                        inv.partyName ||
                        inv.customerName ||
                        inv.customer ||
                        (inv.partyId ? String(inv.partyId) : "Walk-in Customer")
                      }</span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-bold text-blue-600">{inv.regNo || "-"}</span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-medium text-slate-500">{inv.startKms || 0} / {inv.endKms || 0} / {inv.rangeKms || 0}</span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-bold text-orange-600">{inv.oilGaugeLimit || 0}</span>
                    </td>
                    <td className="px-6 py-4">
                      {(() => {
                        const pm = getInvoicePaymentMode(inv, banksMap);

                        if (pm.mode === "Credit") {
                          return (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30">
                              💳 Credit
                            </span>
                          );
                        }
                        if (pm.mode === "Bank") {
                          return (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30">
                              🏦 {pm.label}
                            </span>
                          );
                        }
                        return (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                            💵 Cash
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-medium text-slate-500 truncate max-w-[150px] inline-block" title={inv.notes || "-"}>{inv.notes || "-"}</span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <span className="font-black text-slate-900">{(inv.totalAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <span className={`font-black ${((inv.totalAmount || 0) - (inv.amountReceived || 0)) > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                        {((inv.totalAmount || 0) - (inv.amountReceived || 0)).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center">
                      {(() => {
                        const resolvedStatus = isInvoiceFullyPaid(inv) ? "paid" : String(inv.status || "posted").toLowerCase();
                        return (
                          <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider ${
                            resolvedStatus === "paid" ? "bg-emerald-100 text-emerald-700" :
                            resolvedStatus === "posted" ? "bg-blue-100 text-blue-700" :
                            "bg-orange-100 text-orange-700"
                          }`}>
                            {resolvedStatus}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center justify-center gap-2 group-hover:opacity-100 transition-opacity">
                        <button 
                          onClick={() => setViewOrder(inv)}
                          className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-maroon-800 hover:bg-maroon-50 rounded-lg transition-all" 
                          title="View"
                        >
                          <Eye size={16} />
                        </button>
                        <button 
                          onClick={() => setViewOrder(inv)}
                          className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg transition-all" title="Print Invoice"
                        >
                          <Printer size={16} />
                        </button>
                        <button 
                          onClick={() => {
                            const rawPid = String(inv.partyId?._id || inv.partyId?.id || inv.partyId || "");
                            const partyObj: any = (rawPid && partiesMap[rawPid]) ? partiesMap[rawPid] : (typeof inv.partyId === "object" && inv.partyId ? inv.partyId : null);
                            const custName = partyObj?.companyName || partyObj?.name || inv.partyName || inv.customerName || "Walk-in Customer";
                            const isWalkIn = custName.toLowerCase().includes("walk-in") || custName.toLowerCase().includes("walking");

                            setWaParty(partyObj || {
                              name: custName,
                              phone: inv.customerPhone || "",
                              address: inv.customerAddress || "",
                              balance: isWalkIn ? 0 : undefined
                            });
                            setWaDocData({
                              ...inv,
                              rows: inv.lines || inv.items,
                              lines: inv.lines || inv.items,
                              customerName: custName,
                              customerPhone: partyObj?.phone || inv.customerPhone || "",
                              customerAddress: partyObj?.address || partyObj?.city || inv.customerAddress || "",
                              previousBalance: isWalkIn ? 0 : undefined
                            });
                            setIsWhatsAppModalOpen(true);

                            // Background live balance sync if party isn't cached locally yet
                            if (rawPid && !isWalkIn && !partiesMap[rawPid]) {
                              fetch(`/api/parties/${rawPid}`, { cache: "no-store" })
                                .then(r => r.json())
                                .then(pJson => {
                                  if (pJson?.ok && pJson.data) {
                                    setPartiesMap(prev => ({ ...prev, [rawPid]: pJson.data }));
                                    setWaParty(pJson.data);
                                  }
                                })
                                .catch(() => {});
                            }
                          }}
                          className="p-1.5 text-emerald-600 dark:text-emerald-400 hover:text-[#25D366] hover:bg-[#25D366]/15 rounded-lg transition-all cursor-pointer" title="Send Complete Bill on WhatsApp"
                        >
                          <MessageCircle size={16} />
                        </button>
                        <button 
                          onClick={() => { setEditOrder(inv); setShowForm(true); }}
                          className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all" title="Edit"
                        >
                          <Edit size={16} />
                        </button>
                        <button 
                          onClick={() => deleteInvoice(inv._id)}
                          className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all" 
                          title="Delete"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={13} className="px-6 py-12 text-center">
                    <p className="text-slate-500 dark:text-slate-400 font-medium">No sale invoices found.</p>
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-800 dark:bg-slate-950 text-white">
                <td colSpan={9} className="px-6 py-3 text-xs font-black uppercase tracking-widest">
                  Page Total ({invoices.length} shown of {totalFiltered} matching)
                </td>
                <td className="px-6 py-3 text-right text-xs font-black">{invoices.reduce((s, i) => s + (i.totalAmount || 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                <td className="px-6 py-3 text-right text-xs font-black">{invoices.reduce((s, i) => s + ((i.totalAmount || 0) - (i.amountReceived || 0)), 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                <td colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Pagination & Footer info */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-wrap justify-between items-center gap-4 text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-widest">
          <div className="flex items-center gap-4">
            <span>
              Showing {totalFiltered === 0 ? 0 : pageOffset + 1}–{Math.min(totalFiltered, pageOffset + invoices.length)} of {totalFiltered} invoice(s)
            </span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value) || 50)}
              className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded text-[10px] font-black text-slate-700 dark:text-white outline-none"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-black disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-white"
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <span className="px-2 text-[11px] font-black text-slate-700 dark:text-white">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || isLoading}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              className="flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-black disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-white"
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      <WhatsAppShareModal 
        isOpen={isWhatsAppModalOpen}
        onClose={() => setIsWhatsAppModalOpen(false)}
        party={waParty}
        type="Invoice"
        documentData={waDocData}
        shopProfile={shopProfile}
      />
    </div>
  );
}
