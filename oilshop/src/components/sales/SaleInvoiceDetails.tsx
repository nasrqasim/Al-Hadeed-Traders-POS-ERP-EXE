"use client";

import { useState, useEffect } from "react";
import { 
  ArrowLeft, 
  Edit, 
  Printer, 
  FileText, 
  CheckCircle2, 
  Clock, 
  Link2,
  Calendar,
  User,
  Package,
  MapPin,
  CreditCard,
  MessageCircle
} from "lucide-react";

import { printPage } from "@/lib/excel";
import PrintTemplate from "@/components/print/PrintTemplate";
import WhatsAppShareModal from "@/components/erp/whatsapp/WhatsAppShareModal";

interface SaleInvoiceDetailsProps {
  invoice: any;
  onClose: () => void;
  onEdit: () => void;
}

export default function SaleInvoiceDetails({ invoice, onClose, onEdit }: SaleInvoiceDetailsProps) {
  // Support lines, items, or products array
  const rawItems = Array.isArray(invoice.lines) && invoice.lines.length > 0
    ? invoice.lines
    : Array.isArray(invoice.items) && invoice.items.length > 0
    ? invoice.items
    : Array.isArray(invoice.products) && invoice.products.length > 0
    ? invoice.products
    : [];

  const items = rawItems;
  const itemsDiscount = items.reduce((acc: number, curr: any) => {
    const gross = Number(curr.grossAmount || (curr.cartons || curr.qty || 1) * (curr.rate || curr.unitPrice || 0));
    const net = Number(curr.netAmount !== undefined ? curr.netAmount : (curr.total !== undefined ? curr.total : gross));
    return acc + Math.max(0, gross - net);
  }, 0);

  const carService = Number(invoice.carService || 0);
  const carServiceDiscount = Number(invoice.carServiceDiscount || 0);
  const additionalDiscount = Number(invoice.discountAmount || 0);

  // Customer resolution state
  const initialCustomerName = 
    (typeof invoice.partyId === "object" && invoice.partyId !== null ? (invoice.partyId.companyName || invoice.partyId.name) : null) ||
    invoice.customerName ||
    invoice.partyName ||
    invoice.customer ||
    "";

  const [customerName, setCustomerName] = useState<string>(initialCustomerName);
  const [customerPhone, setCustomerPhone] = useState<string>(invoice.partyId?.phone || invoice.customerPhone || "");
  const [partyDetails, setPartyDetails] = useState<any>(
    typeof invoice.partyId === "object" && invoice.partyId !== null ? invoice.partyId : null
  );
  const [shopProfile, setShopProfile] = useState<any>(null);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);

  useEffect(() => {
    if (!customerName && invoice.partyId) {
      const rawPid = typeof invoice.partyId === "string" 
        ? invoice.partyId 
        : String(invoice.partyId._id || invoice.partyId.id || "");

      if (rawPid) {
        import("@/lib/dexie").then(({ offlineDB }) => {
          offlineDB.parties.where("_id").equals(rawPid).first().then((p: any) => {
            if (p) {
              setCustomerName(p.companyName || p.name || rawPid);
              if (p.phone) setCustomerPhone(p.phone);
            } else {
              fetch(`/api/parties/${rawPid}`).then(r => r.json()).then(res => {
                if (res?.data) {
                  setCustomerName(res.data.companyName || res.data.name || rawPid);
                  if (res.data.phone) setCustomerPhone(res.data.phone);
                }
              }).catch(() => {});
            }
          }).catch(() => {});
        }).catch(() => {});
      }
    }
  }, [invoice, customerName]);

  const totalAmount = Number(invoice.totalAmount !== undefined ? invoice.totalAmount : (invoice.total || 0));
  const amountReceived = Number(invoice.amountReceived || 0);
  const balanceDue = invoice.balance !== undefined ? Number(invoice.balance) : Math.max(0, totalAmount - amountReceived);

  const locationName = typeof invoice.locationId === "object" && invoice.locationId !== null
    ? (invoice.locationId.name || invoice.locationId.title || "-")
    : (invoice.locationName || invoice.location || "-");

  const employeeName = typeof invoice.employeeId === "object" && invoice.employeeId !== null
    ? (invoice.employeeId.name || invoice.employeeId.fullName || "-")
    : (invoice.employeeName || invoice.salesman || "-");

  return (
    <div className="bg-slate-50 dark:bg-slate-800/50 min-h-screen">
      <div className="print:hidden">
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
              <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">{invoice.invoiceNo}</h1>
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                invoice.status?.toLowerCase() === "paid" ? "bg-emerald-100 text-emerald-700" : 
                invoice.status?.toLowerCase() === "posted" ? "bg-blue-100 text-blue-700" : 
                "bg-orange-100 text-orange-700"
              }`}>
                {invoice.status || "Posted"}
              </span>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={async () => {
                if (!shopProfile) {
                  fetch("/api/shop-profile").then((r) => r.json()).then((j) => { if (j?.ok) setShopProfile(j.data); }).catch(() => {});
                }
                const rawPid = typeof invoice.partyId === "string"
                  ? invoice.partyId
                  : String(invoice.partyId?._id || invoice.partyId?.id || "");
                if (rawPid && (!partyDetails || partyDetails.balance === undefined) && !customerName.toLowerCase().includes("walk-in")) {
                  fetch(`/api/parties/${rawPid}`).then((r) => r.json()).then((j) => { if (j?.ok && j.data) setPartyDetails(j.data); }).catch(() => {});
                }
                setShowWhatsAppModal(true);
              }}
              className="px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-white bg-[#25D366] hover:bg-[#1EBE5D] rounded-lg flex items-center shadow-lg shadow-[#25D366]/20 transition-all"
            >
              <MessageCircle size={15} className="mr-1.5" /> WhatsApp Sharing
            </button>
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
          {/* Top 4 Metrics Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1 sm:mb-2">Total Amount</p>
              <h3 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white">
                PKR {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </h3>
            </div>
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1 sm:mb-2">Balance Due</p>
              <h3 className={`text-lg sm:text-2xl font-black ${balanceDue > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                PKR {balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </h3>
            </div>
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1 sm:mb-2">Invoice Date</p>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {invoice.date ? new Date(invoice.date).toLocaleDateString() : "-"}
              </h3>
            </div>
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
              <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1 sm:mb-2">Due Date</p>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString() : (invoice.date ? new Date(invoice.date).toLocaleDateString() : "-")}
              </h3>
            </div>
          </div>

          {/* Invoice Details Grid */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-[2.5rem] p-5 sm:p-8 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 left-0 w-2 h-full bg-maroon-800" />
            <h2 className="text-xs sm:text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] mb-6">Billing Information</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-y-6 gap-x-6 sm:gap-x-12">
              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Customer</p>
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  {customerName || "Walk-in Customer"}
                </p>
                {customerPhone && <p className="text-[11px] text-slate-500 font-medium">{customerPhone}</p>}
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Terms</p>
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{invoice.paymentTerms || "Cash"}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Vehicle No</p>
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{invoice.regNo || "-"}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">KMs (S/E/R)</p>
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{invoice.startKms || 0} / {invoice.endKms || 0} / {invoice.rangeKms || 0}</p>
              </div>

              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Location</p>
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{locationName}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Sales Person</p>
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{employeeName}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Oil Gauge Limit</p>
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{invoice.oilGaugeLimit || 0}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Remarks</p>
                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">{invoice.notes || "-"}</p>
              </div>
            </div>
          </section>

          {/* Line Items Table */}
          <section className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-[2.5rem] border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
              <h3 className="text-xs sm:text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">
                Invoice Items ({items.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-10 text-center">#</th>
                    <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest min-w-[180px]">Description</th>
                    <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">Qty / Ctn</th>
                    <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">Rate</th>
                    <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">Gross Amt</th>
                    <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">Disc %</th>
                    <th className="px-4 sm:px-6 py-3.5 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-right">Net Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-bold text-xs sm:text-sm">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-8 text-center text-xs font-bold text-slate-400 dark:text-slate-500">
                        No itemized lines recorded for this invoice.
                      </td>
                    </tr>
                  ) : (
                    items.map((item: any, index: number) => {
                      const desc = item.description || item.itemId?.name || item.itemName || item.name || "Item";
                      const qty = item.cartons || item.qty || 0;
                      const rate = item.rate || item.unitPrice || item.price || 0;
                      const gross = item.grossAmount !== undefined ? item.grossAmount : (qty * rate);
                      const discPercent = item.discountPercent || item.discPercent || 0;
                      const net = item.netAmount !== undefined ? item.netAmount : (item.total !== undefined ? item.total : gross);

                      return (
                        <tr key={item.id || item._id || index} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                          <td className="px-4 sm:px-6 py-4 text-xs font-bold text-slate-400 text-center">{index + 1}</td>
                          <td className="px-4 sm:px-6 py-4 text-slate-800 dark:text-slate-200 font-bold">{desc}</td>
                          <td className="px-4 sm:px-6 py-4 text-slate-900 dark:text-white text-center">{qty}</td>
                          <td className="px-4 sm:px-6 py-4 text-slate-900 dark:text-white text-center">{Number(rate).toLocaleString()}</td>
                          <td className="px-4 sm:px-6 py-4 text-slate-900 dark:text-white text-center">{Number(gross).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                          <td className="px-4 sm:px-6 py-4 text-rose-600 text-center">{discPercent}%</td>
                          <td className="px-4 sm:px-6 py-4 text-slate-900 dark:text-white text-right font-black">{Number(net).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            
            <div className="p-4 sm:p-8 bg-white dark:bg-slate-900 flex flex-col items-end space-y-3">
              <div className="w-full sm:w-80 space-y-3">
                <div className="flex justify-between text-xs sm:text-sm">
                  <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Subtotal (Gross)</span>
                  <span className="font-bold text-slate-900 dark:text-white">{(invoice.subTotal || totalAmount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                </div>
                {itemsDiscount > 0 && (
                  <div className="flex justify-between text-xs sm:text-sm">
                    <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Product Discount</span>
                    <span className="font-bold text-rose-600">-{itemsDiscount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                )}
                {carService > 0 && (
                  <div className="flex justify-between text-xs sm:text-sm">
                    <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Car Service Charges</span>
                    <span className="font-bold text-slate-900 dark:text-white">+{carService.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                )}
                {carServiceDiscount > 0 && (
                  <div className="flex justify-between text-xs sm:text-sm">
                    <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Car Wash Discount</span>
                    <span className="font-bold text-rose-600">-{carServiceDiscount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                )}
                {additionalDiscount > 0 && (
                  <div className="flex justify-between text-xs sm:text-sm">
                    <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Additional Discount</span>
                    <span className="font-bold text-rose-600">-{additionalDiscount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                )}
                {invoice.taxAmount > 0 && (
                  <div className="flex justify-between text-xs sm:text-sm">
                    <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Sales Tax</span>
                    <span className="font-bold text-slate-900 dark:text-white">+{(invoice.taxAmount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                )}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center">
                  <span className="text-xs font-black text-maroon-800 uppercase tracking-[0.2em]">Invoice Total (PKR)</span>
                  <span className="text-xl sm:text-2xl font-black text-maroon-800 tracking-tight">{totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      <PrintTemplate 
        formatName="Sale Invoice" 
        data={{
          invoiceNo: invoice.invoiceNo,
          date: invoice.date,
          customer: customerName || "Walk-in Customer",
          linkedRef: invoice.linkedRef || invoice.reference,
          total: totalAmount,
          subtotal: invoice.subTotal || totalAmount,
          taxAmount: invoice.taxAmount || 0,
          discountAmount: invoice.discountAmount || 0,
          carService: invoice.carService || 0,
          carServiceDiscount: invoice.carServiceDiscount || 0,
          regNo: invoice.regNo,
          startKms: invoice.startKms,
          endKms: invoice.endKms,
          rangeKms: invoice.rangeKms,
          amountReceived: invoice.amountReceived || 0,
          previousBalance: invoice.previousBalance !== undefined 
            ? invoice.previousBalance 
            : (invoice.partyId?.balance !== undefined 
                ? (invoice.partyId.balance - Math.max(0, (totalAmount - Number(invoice.amountReceived || 0))))
                : 0),
          availableAdvance: invoice.availableAdvance !== undefined 
            ? invoice.availableAdvance 
            : (invoice.partyId?.availableAdvance || (Number(invoice.partyId?.balance || 0) < 0 ? Math.abs(Number(invoice.partyId.balance)) : 0)),
        }}
        items={items}
      />

      <WhatsAppShareModal
        isOpen={showWhatsAppModal}
        onClose={() => setShowWhatsAppModal(false)}
        party={
          partyDetails || {
            name: customerName || "Walk-in Customer",
            phone: customerPhone,
            address: invoice.customerAddress || "",
            balance: customerName.toLowerCase().includes("walk-in") ? 0 : undefined,
          }
        }
        type="Invoice"
        documentData={{
          ...invoice,
          lines: items,
          rows: items,
          customerName: customerName || "Walk-in Customer",
          customerPhone,
        }}
        shopProfile={shopProfile}
      />
    </div>
  );
}
