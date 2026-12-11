"use client";

import { useState, useEffect } from "react";
import { 
  ArrowLeft, 
  Edit, 
  Printer, 
  CheckCircle2, 
  Calendar,
  User,
  Package,
  MapPin,
  FileText,
  Building,
  Link2,
  Wallet,
  Receipt,
  Clock
} from "lucide-react";
import { printPage } from "@/lib/excel";

interface NonTaxSaleInvoiceDetailsProps {
  record: any;
  onClose: () => void;
  onEdit: () => void;
}

export default function NonTaxSaleInvoiceDetails({ record, onClose, onEdit }: NonTaxSaleInvoiceDetailsProps) {
  const rawItems = Array.isArray(record.lines) && record.lines.length > 0
    ? record.lines
    : Array.isArray(record.items) && record.items.length > 0
    ? record.items
    : Array.isArray(record.products) && record.products.length > 0
    ? record.products
    : [];

  const items = rawItems;

  const totalAmount = Number(record.totalAmount !== undefined ? record.totalAmount : (record.total || 0));
  const amountReceived = Number(record.amountReceived || 0);
  const balanceDue = record.balance !== undefined ? Number(record.balance) : Math.max(0, totalAmount - amountReceived);

  // Customer name resolution
  const initialCustomerName = 
    (typeof record.partyId === "object" && record.partyId !== null ? (record.partyId.companyName || record.partyId.name) : null) ||
    record.customer ||
    record.customerName ||
    record.partyName ||
    "";

  const [customerName, setCustomerName] = useState<string>(initialCustomerName);

  useEffect(() => {
    if (!customerName && record.partyId) {
      const rawPid = typeof record.partyId === "string" 
        ? record.partyId 
        : String(record.partyId._id || record.partyId.id || "");

      if (rawPid) {
        import("@/lib/dexie").then(({ offlineDB }) => {
          offlineDB.parties.where("_id").equals(rawPid).first().then((p: any) => {
            if (p) {
              setCustomerName(p.companyName || p.name || rawPid);
            } else {
              fetch(`/api/parties/${rawPid}`).then(r => r.json()).then(res => {
                if (res?.data) {
                  setCustomerName(res.data.companyName || res.data.name || rawPid);
                }
              }).catch(() => {});
            }
          }).catch(() => {});
        }).catch(() => {});
      }
    }
  }, [record, customerName]);

  return (
    <div className="bg-slate-50 dark:bg-slate-800/50 min-h-screen">
      {/* Header Actions */}
      <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 sm:py-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center space-x-3">
          <button 
            onClick={onClose} 
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <ArrowLeft size={16} /> Back to List
          </button>
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">{record.invoiceNo}</h1>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
              record.status?.toLowerCase() === "paid" ? "bg-emerald-100 text-emerald-700" : 
              record.status?.toLowerCase() === "posted" ? "bg-blue-100 text-blue-700" :
              "bg-orange-100 text-orange-700"
            }`}>
              {record.status || "Posted"}
            </span>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          <button 
            onClick={onEdit}
            className="px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-white bg-maroon-800 hover:bg-maroon-900 rounded-lg flex items-center shadow-lg shadow-maroon-800/10 transition-all"
          >
            <Edit size={15} className="mr-1.5" /> Edit
          </button>
          <button 
            onClick={printPage} 
            className="px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg flex items-center transition-all border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm"
          >
            <Printer size={15} className="mr-1.5" /> Print
          </button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
        {/* Invoice Summary Grid */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-[2.5rem] p-5 sm:p-8 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 w-2 h-full bg-maroon-800" />
          <h2 className="text-xs sm:text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] mb-6">Invoice Summary</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-y-6 gap-x-6 sm:gap-x-12">
            <div className="space-y-1">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Customer</p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{customerName || "Walk-in Customer"}</p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Billing Date</p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                {record.date ? new Date(record.date).toLocaleDateString() : "-"}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Reference</p>
              <p className="text-xs sm:text-sm font-bold text-slate-500 dark:text-slate-400 uppercase">{record.linkedRef || record.reference || "-"}</p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Grand Total</p>
              <p className="text-xs sm:text-sm font-black text-maroon-800">
                Rs. {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Balance Owed</p>
              <p className={`text-xs sm:text-sm font-black ${balanceDue > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                Rs. {balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Location</p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white font-sans">
                {typeof record.locationId === "object" && record.locationId ? (record.locationId.name || "Main Branch") : "Main Branch"}
              </p>
            </div>
            <div className="space-y-1 md:col-span-2">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Payment Account</p>
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                {record.paymentMethod || "Cash in Hand"}
              </p>
            </div>
          </div>
        </section>

        {/* Line Items Table */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-[2.5rem] border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
            <h3 className="text-xs sm:text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">
              Itemized Billing ({items.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-10 text-center">#</th>
                  <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest min-w-[200px]">Description</th>
                  <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">Qty / Ctn</th>
                  <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">Unit Price</th>
                  <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-bold text-xs sm:text-sm">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-xs font-bold text-slate-400 dark:text-slate-500">
                      No items recorded for this invoice.
                    </td>
                  </tr>
                ) : (
                  items.map((item: any, index: number) => {
                    const desc = item.description || item.itemId?.name || item.itemName || item.name || "Item";
                    const qty = item.cartons || item.qty || 0;
                    const price = item.rate || item.unitPrice || item.price || 0;
                    const total = item.netAmount !== undefined ? item.netAmount : (item.total !== undefined ? item.total : (qty * price));

                    return (
                      <tr key={item.id || item._id || index} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="px-4 sm:px-6 py-4 text-xs font-bold text-slate-400 text-center">{index + 1}</td>
                        <td className="px-4 sm:px-6 py-4 text-slate-800 dark:text-slate-200 font-bold">{desc}</td>
                        <td className="px-4 sm:px-6 py-4 text-slate-900 dark:text-white text-center">{qty}</td>
                        <td className="px-4 sm:px-6 py-4 text-slate-900 dark:text-white text-center">{Number(price).toLocaleString()}</td>
                        <td className="px-4 sm:px-6 py-4 text-slate-900 dark:text-white text-right font-black">
                          {Number(total).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          
          <div className="p-4 sm:p-8 bg-white dark:bg-slate-900 flex flex-col items-end space-y-3">
            <div className="w-full sm:w-80 space-y-3">
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center">
                <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-[0.2em]">Payable Amount</span>
                <span className="text-xl sm:text-2xl font-black text-maroon-800 tracking-tight">
                  Rs. {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
