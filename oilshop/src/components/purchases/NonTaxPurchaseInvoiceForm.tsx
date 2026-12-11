"use client";

import { useState, useEffect, useMemo } from "react";
import ItemSearchInput from "@/components/erp/ui/ItemSearchInput";
import {
  buildPersistedLines,
  resolveRefId,
  resolvePaymentAccountId,
  toIdString,
  type PurchaseLineRow,
} from "@/lib/purchaseFormUtils";
import {
  hydratePurchaseForm,
  mapRecordToLineRows,
  resolvePartyIdWithLookup,
} from "@/lib/purchaseFormHydrate";
import {
  applyPurchaseUnitFieldUpdate,
  defaultPurchaseUnitsForItem,
  resolveCatalogItem,
} from "@/lib/itemUnits";
import {
  Plus, 
  Trash2, 
  Save, 
  ArrowLeft, 
  X, 
  CheckCircle2, 
  RotateCcw,
  Wallet,
  Receipt,
  User,
  Calendar,
  FileText,
  Link2,
  Percent,
  Building,
  MapPin,
  CreditCard,
  Building2,
  Coins
} from "lucide-react";

interface NonTaxPurchaseInvoiceFormProps {
  onClose: () => void;
  onSave?: (data: any) => void;
  initialData?: any;
}

function buildFormState(
  initialData?: Record<string, unknown> | null,
  vendors: Array<{ _id: string; companyName?: string; name?: string }> = []
) {
  const dateVal = initialData?.date ? new Date(String(initialData.date)).toISOString().split("T")[0] : new Date().toISOString().split("T")[0];
  const dueVal = initialData?.dueDate
    ? new Date(String(initialData.dueDate)).toISOString().split("T")[0]
    : "";
  return {
    invoiceNumber: String(initialData?.invoiceNo || "Auto-generated"),
    invoiceDate: dateVal,
    status: String(initialData?.status || "Draft"),
    linkToGRN: String(initialData?.linkToGRN || initialData?.reference || ""),
    linkToPO: String(initialData?.linkToPO || ""),
    vendorId: resolvePartyIdWithLookup(initialData, vendors),
    vendorInvoiceNo: String(initialData?.vendorInvNo || ""),
    vendorInvoiceDate: initialData?.vendorInvoiceDate
      ? new Date(String(initialData.vendorInvoiceDate)).toISOString().split("T")[0]
      : "",
    dueDate: dueVal,
    paymentTerms: String(initialData?.paymentTerms || "30 days"),
    poReference: String(initialData?.reference || ""),
    currency: String(initialData?.currency || "PKR"),
    employeeId: resolveRefId(initialData, "employeeId"),
    jobId: resolveRefId(initialData, "jobId"),
    locationId: resolveRefId(initialData, "locationId"),
    amountPaid: Number(initialData?.amountReceived || 0),
    paymentMethod: String(initialData?.paymentMethod || "Cash"),
    paymentAccountId: resolvePaymentAccountId(initialData),
    notes: String(initialData?.notes || ""),
  };
}

export default function NonTaxPurchaseInvoiceForm({ onClose, onSave, initialData }: NonTaxPurchaseInvoiceFormProps) {
  const isEdit = Boolean(initialData?._id);
  const [items, setItems] = useState<PurchaseLineRow[]>(() => mapRecordToLineRows(initialData));
  const [formData, setFormData] = useState(() => buildFormState(initialData, []));

  const [availableItems, setAvailableItems] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [banks, setBanks] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);

  const fetchData = async () => {
    try {
      const [itemsRes, partiesRes, employeesRes, jobsRes, locationsRes, banksRes] = await Promise.all([
        fetch("/api/items"),
        fetch("/api/parties"),
        fetch("/api/employees"),
        fetch("/api/jobs"),
        fetch("/api/locations"),
        fetch("/api/banks")
      ]);
      const [itemsJson, partiesJson, employeesJson, jobsJson, locationsJson, banksJson] = await Promise.all([
        itemsRes.json(),
        partiesRes.json(),
        employeesRes.json(),
        jobsRes.json(),
        locationsRes.json(),
        banksRes.json()
      ]);
      
      if (itemsJson.ok) setAvailableItems(itemsJson.data);
      if (partiesJson.ok) setVendors(partiesJson.data.filter((p: any) => p.type === "Vendor"));
      if (employeesJson.ok) setEmployees(employeesJson.data);
      if (jobsJson.ok) setJobs(jobsJson.data);
      if (locationsJson.ok) setLocations(locationsJson.data);
      if (banksJson.ok && Array.isArray(banksJson.data)) setBanks(banksJson.data);
    } catch (e) { console.error(e); }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const invoiceId = toIdString(initialData?._id);

  useEffect(() => {
    if (!isEdit || !invoiceId || !initialData) return;
    hydratePurchaseForm(initialData, vendors, buildFormState, setFormData, setItems);
  }, [isEdit, invoiceId, vendors.length]);

  const addItem = () => setItems([...items, { id: Date.now().toString(), itemId: "", itemCode: "", description: "", cartons: 1, gallons: 4, liters: 16, unitPrice: 0, discPercent: 0, total: 0 }]);
  const removeItem = (id: string) => setItems(items.filter(i => i.id !== id));
  
  const [showItemSearch, setShowItemSearch] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const handleItemKeyDown = (e: React.KeyboardEvent, lineId: string, filteredItems: any[]) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex(prev => (prev < filteredItems.length - 1 ? prev + 1 : prev));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex(prev => (prev > 0 ? prev - 1 : prev));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filteredItems[activeIndex]) {
        updateItem(lineId, "itemId", filteredItems[activeIndex]._id);
        setShowItemSearch(null);
      }
    } else if (e.key === "Escape") {
      setShowItemSearch(null);
    }
  };

  const updateItem = (id: string, field: keyof PurchaseLineRow, value: unknown) => {
    setItems((prev) => prev.map((i) => {
      if (i.id === id) {
        let updated = { ...i, [field]: value };


        if (field === "itemId") {
          const selected = availableItems.find((ai) => ai._id === value);
          if (selected) {
            updated.itemCode = selected.code;
            updated.description = selected.name;
            updated.unitPrice = selected.purchaseRate || selected.rate || 0;
            updated = defaultPurchaseUnitsForItem(updated, selected);
          }
        }

        if (field === "cartons" || field === "gallons" || field === "liters") {
          const selected = resolveCatalogItem(availableItems, updated);
          updated = applyPurchaseUnitFieldUpdate(updated, field, value as number | string, selected);
        }

        const base = (Number(updated.cartons) || 0) * (updated.unitPrice || 0);
        updated.total = base - (base * (updated.discPercent || 0) / 100);
        return updated;
      }
      return i;
    }));
  };

  const [bottomDiscount, setBottomDiscount] = useState<number>(
    Number(initialData?.additionalDiscount || initialData?.bottomDiscount || 0)
  );

  const subTotal = items.reduce((sum, i) => sum + ((i.cartons || 0) * (i.unitPrice || 0)), 0);
  const lineDiscount = items.reduce((sum, i) => sum + (((i.cartons || 0) * (i.unitPrice || 0)) * (i.discPercent || 0) / 100), 0);
  const totalDiscount = lineDiscount + Number(bottomDiscount || 0);
  const totalPKR = Math.max(0, subTotal - totalDiscount);
  const balanceAfterPayment = Math.max(0, totalPKR - formData.amountPaid);

  const handleSave = async (status: "Draft" | "Posted") => {
    const lines = await buildPersistedLines(items, availableItems);
    const computedTotal = items.reduce(
      (sum, i) => sum + (i.total || (i.cartons || 0) * (i.unitPrice || 0)),
      0
    );
    const totalPKR =
      computedTotal > 0
        ? computedTotal
        : Number(isEdit ? initialData?.totalAmount : 0) || subTotal - totalDiscount;

    const linkRef = formData.linkToGRN || formData.poReference;
    const payload = {
      invoiceNo:
        formData.invoiceNumber === "Auto-generated"
          ? `NTPI-${Date.now().toString().slice(-6)}`
          : formData.invoiceNumber,
      type: "non_tax_purchase",
      date: formData.invoiceDate,
      dueDate: formData.dueDate || undefined,
      partyId: formData.vendorId || null,
      vendorInvNo: formData.vendorInvoiceNo,
      vendorInvoiceDate: formData.vendorInvoiceDate || undefined,
      reference: linkRef,
      linkToGRN: formData.linkToGRN,
      linkToPO: formData.linkToPO,
      currency: formData.currency,
      totalAmount: totalPKR || subTotal - totalDiscount,
      balance: (totalPKR || subTotal - totalDiscount) - formData.amountPaid,
      amountReceived: formData.amountPaid,
      amountPaid: formData.amountPaid,
      paymentMethod: formData.paymentMethod,
      paymentAccountId: formData.paymentAccountId || null,
      bankId: (formData.paymentMethod === "Bank" && formData.paymentAccountId !== "cash") ? formData.paymentAccountId : null,
      bankName: (formData.paymentMethod === "Bank" && formData.paymentAccountId !== "cash")
        ? (banks.find(b => String(b._id || b.id) === String(formData.paymentAccountId))?.name || "Bank")
        : "",
      status: balanceAfterPayment <= 0 && status === "Posted" ? "paid" : status.toLowerCase(),
      employeeId: formData.employeeId || null,
      jobId: formData.jobId || null,
      locationId: formData.locationId || null,
      lines,
      subTotal,
      discountAmount: totalDiscount,
      additionalDiscount: Number(bottomDiscount) || 0,
      notes: formData.notes,
    };

    try {
      const docId = toIdString(initialData?._id);
      const url = isEdit && docId ? `/api/invoices/${docId}` : "/api/invoices";
      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        alert(`Non-Tax Purchase Invoice ${isEdit ? "updated" : "saved"} successfully!`);
        onSave?.(json.data);
        onClose();
      } else {
        alert("Error: " + (json.message || json.error || "Save failed"));
      }
    } catch (e) {
      console.error(e);
      alert("Failed to save invoice");
    }
  };

  const formTitle = useMemo(
    () => (isEdit ? `Edit ${formData.invoiceNumber}` : "New Non-Tax Purchase Invoice"),
    [isEdit, formData.invoiceNumber]
  );

  return (
    <div className="bg-slate-50 dark:bg-slate-800/50 min-h-screen font-sans">
      {/* Header Actions */}
      <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between shadow-sm">
        <div className="flex items-center space-x-6">
          <button onClick={onClose} className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 dark:text-slate-500 hover:text-maroon-800 hover:bg-maroon-50 rounded-lg transition-all">
            <ArrowLeft size={16} /> Back to List
          </button>
          <div className="h-8 w-[1px] bg-slate-200" />
          <div>
            <h1 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">{formTitle}</h1>
          </div>
        </div>
        <div className="flex items-center space-x-3">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 dark:bg-slate-800 rounded-lg flex items-center transition-all border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
            <X size={16} className="mr-2" /> Cancel
          </button>
          <button type="button" onClick={() => handleSave("Draft")} className="px-4 py-2 text-sm font-bold text-white bg-maroon-800 hover:bg-maroon-900 rounded-lg flex items-center shadow-lg shadow-maroon-800/10 transition-all">
            <Save size={16} className="mr-2" /> Save Draft
          </button>
          <button type="button" onClick={() => handleSave("Posted")} className="px-4 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center shadow-lg shadow-emerald-600/10 transition-all">
            <CheckCircle2 size={16} className="mr-2" /> Save & Post
          </button>
        </div>
      </div>

      <div className="max-w-[1600px] mx-auto p-8 space-y-8 pb-32">
        {/* Section 1: Billing Details */}
        <section className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 w-2 h-full bg-maroon-800" />
          <div className="flex items-center space-x-2 mb-8">
            <h2 className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">Billing Information</h2>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-4 gap-x-8 gap-y-6">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Invoice Number</label>
              <input value={formData.invoiceNumber} disabled className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 rounded-2xl text-sm font-bold text-slate-400 dark:text-slate-500 cursor-not-allowed" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Invoice Date</label>
              <input type="date" value={formData.invoiceDate} onChange={(e) => setFormData({...formData, invoiceDate: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Vendor</label>
              <select value={formData.vendorId} onChange={(e) => setFormData({...formData, vendorId: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all">
                <option value="">-- Select Vendor --</option>
                {vendors.map(v => (
                  <option key={v._id} value={v._id}>{v.companyName || v.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Vendor Inv #</label>
              <input placeholder="Enter vendor invoice #" value={formData.vendorInvoiceNo} onChange={(e) => setFormData({...formData, vendorInvoiceNo: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all" />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Due Date</label>
              <input type="date" value={formData.dueDate} onChange={(e) => setFormData({...formData, dueDate: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Location</label>
              <select value={formData.locationId} onChange={(e) => setFormData({...formData, locationId: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all">
                <option value="">-- Select Location --</option>
                {locations.map(loc => (
                  <option key={loc._id} value={loc._id}>{loc.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Currency</label>
              <select value={formData.currency} onChange={(e) => setFormData({...formData, currency: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all">
                <option value="PKR">PKR</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Link to GRN/PO</label>
              <input placeholder="Link to document" value={formData.linkToGRN} onChange={(e) => setFormData({...formData, linkToGRN: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Employee</label>
              <select value={formData.employeeId} onChange={(e) => setFormData({...formData, employeeId: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all">
                <option value="">-- Select Employee --</option>
                {employees.map(emp => (
                  <option key={emp._id} value={emp._id}>{emp.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Job</label>
              <select value={formData.jobId} onChange={(e) => setFormData({...formData, jobId: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all">
                <option value="">-- Select Job --</option>
                {jobs.map(job => (
                  <option key={job._id} value={job._id}>{job.title || job.name}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Section 2: Line Items */}
        <section className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden relative">
          <div className="absolute top-0 left-0 w-2 h-full bg-slate-400/20" />
          <div className="p-8 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50/30">
            <h3 className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">Purchase Items</h3>
            <button onClick={addItem} className="px-4 py-2 text-[10px] font-black bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-xl uppercase tracking-widest flex items-center transition-all hover:bg-slate-50 dark:hover:bg-slate-800/50 dark:bg-slate-800/50 shadow-sm">
              <Plus size={14} className="mr-1.5 text-maroon-800" /> Add Row
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/50/50 border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-12 text-center">#</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-40">Item Code</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest min-w-[200px]">Description</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-20 text-center">Ctns</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-20 text-center">Gals</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-20 text-center">Ltrs</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-28 text-center">Unit Price</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-20 text-center">Disc %</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-32 text-right">Total</th>
                  <th className="px-8 py-4 w-12 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 font-bold">
                {items.map((item, index) => {
                  const query = (item.itemCode || "").toLowerCase();
                  const filteredItems = availableItems.filter(i => 
                    i.code.toLowerCase().includes(query) || i.name.toLowerCase().includes(query)
                  ).sort((a, b) => {
                    const aStart = a.name.toLowerCase().startsWith(query) || a.code.toLowerCase().startsWith(query);
                    const bStart = b.name.toLowerCase().startsWith(query) || b.code.toLowerCase().startsWith(query);
                    if (aStart && !bStart) return -1;
                    if (!aStart && bStart) return 1;
                    return 0;
                  });

                  return (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 dark:bg-slate-800/50/30 transition-colors group">
                    <td className="px-8 py-4 text-xs font-bold text-slate-300 text-center">{index + 1}</td>
                    <td className="px-4 py-4">
                      <ItemSearchInput
                        value={item.itemCode || ""}
                        availableItems={availableItems}
                        onSelect={(selected) => updateItem(item.id, "itemId", selected._id)}
                        onChange={(val) => updateItem(item.id, "itemCode", val)}
                        placeholder="Search item..."
                      />
                    </td>
                    <td className="px-8 py-4">
                      <input placeholder="Description" value={item.description} onChange={(e) => updateItem(item.id, "description", e.target.value)} className="w-full bg-transparent text-sm font-medium focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all" />
                    </td>
                    <td className="px-2 py-4 text-center">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={item.cartons}
                        onChange={(e) => updateItem(item.id, "cartons", e.target.value === "" ? "" : Number(e.target.value))}
                        onBlur={(e) => updateItem(item.id, "cartons", Number(e.target.value) || 0)}
                        className="w-full bg-transparent text-sm font-black text-center focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all"
                      />
                    </td>
                    <td className="px-2 py-4 text-center">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={item.gallons}
                        onChange={(e) => updateItem(item.id, "gallons", e.target.value === "" ? "" : Number(e.target.value))}
                        onBlur={(e) => updateItem(item.id, "gallons", Number(e.target.value) || 0)}
                        className="w-full bg-transparent text-sm font-black text-center focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all"
                      />
                    </td>
                    <td className="px-2 py-4 text-center">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={item.liters}
                        onChange={(e) => updateItem(item.id, "liters", e.target.value === "" ? "" : Number(e.target.value))}
                        onBlur={(e) => updateItem(item.id, "liters", Number(e.target.value) || 0)}
                        className="w-full bg-transparent text-sm font-black text-center focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all"
                      />
                    </td>
                    <td className="px-4 py-4">
                      <input type="number" value={item.unitPrice} onChange={(e) => updateItem(item.id, "unitPrice", parseFloat(e.target.value) || 0)} className="w-full bg-transparent text-sm font-black text-center focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all" />
                    </td>
                    <td className="px-4 py-4">
                      <input type="number" value={item.discPercent} onChange={(e) => updateItem(item.id, "discPercent", parseFloat(e.target.value) || 0)} className="w-full bg-transparent text-sm font-black text-center focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all text-maroon-800" />
                    </td>
                    <td className="px-8 py-4 text-right">
                      <span className="text-sm font-black text-slate-900 dark:text-white">{item.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </td>
                    <td className="px-8 py-4 text-center">
                      <button onClick={() => removeItem(item.id)} className="p-2 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all opacity-0 group-hover:opacity-100">
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                );
                })}
              </tbody>
            </table>
          </div>
          
          <div className="p-8 bg-white dark:bg-slate-900 flex flex-col items-end space-y-3">
            <div className="w-full md:w-80 space-y-4">
              <div className="flex justify-between text-sm">
                <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Subtotal</span>
                <span className="font-bold text-slate-900 dark:text-white">{subTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
              {lineDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Line Discount</span>
                  <span className="font-bold text-rose-600">-{lineDiscount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                </div>
              )}
              <div className="flex justify-between items-center text-sm bg-rose-50/60 dark:bg-rose-950/20 p-2.5 rounded-xl border border-rose-100 dark:border-rose-900/40">
                <div className="flex items-center gap-1.5 font-black text-rose-700 dark:text-rose-400 uppercase tracking-widest text-[10px]">
                  <Percent size={14} className="text-rose-600" />
                  <span>Bottom Discount</span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-rose-600 font-bold">-Rs.</span>
                  <input
                    type="number"
                    min="0"
                    value={bottomDiscount || ""}
                    onChange={e => setBottomDiscount(Math.max(0, Number(e.target.value) || 0))}
                    placeholder="0.00"
                    className="w-28 px-2 py-1 text-right font-black text-rose-700 dark:text-rose-300 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-sm"
                  />
                </div>
              </div>
              <div className="flex justify-between text-sm">
                <span className="font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest text-[10px]">Total Discount</span>
                <span className="font-bold text-rose-600">-{totalDiscount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center">
                <span className="text-xs font-black text-maroon-800 uppercase tracking-[0.2em]">Grand Total (PKR)</span>
                <span className="text-3xl font-black text-maroon-800 tracking-tighter">{totalPKR.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Payment Channel & Vendor Khata */}
        <section className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden space-y-6">
          <div className="absolute top-0 left-0 w-2 h-full bg-emerald-600" />
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center space-x-2">
              <Wallet size={20} className="text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-black text-slate-700 dark:text-white uppercase tracking-[0.2em]">
                Payment Channel &amp; Vendor Khata (طریقہ ادائیگی و ادھار کھاتہ)
              </h2>
            </div>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              {formData.paymentMethod === "Cash" ? "Cash Purchase (نقد)" : formData.paymentMethod === "Bank" ? "Bank / Digital (بینک)" : "Vendor Khata (ادھار کھاتہ)"}
            </span>
          </div>

          {/* 3 Payment Mode Buttons */}
          <div>
            <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-2.5">
              Select Payment Mode (ادائیگی کا طریقہ منتخب کریں)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setFormData(prev => ({
                  ...prev,
                  paymentMethod: "Cash",
                  paymentAccountId: "cash",
                  amountPaid: totalPKR
                }))}
                className={`flex items-center justify-center gap-2 p-3.5 rounded-2xl border font-bold text-sm transition-all cursor-pointer ${
                  formData.paymentMethod === "Cash"
                    ? "bg-emerald-600 text-white border-emerald-600 shadow-md ring-2 ring-emerald-500/30"
                    : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60"
                }`}
              >
                <Coins size={18} />
                <span>Cash (نقد ادا کیا)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const firstBankId = banks.length > 0 ? String(banks[0]._id || banks[0].id) : "bank";
                  setFormData(prev => ({
                    ...prev,
                    paymentMethod: "Bank",
                    paymentAccountId: firstBankId,
                    amountPaid: totalPKR
                  }));
                }}
                className={`flex items-center justify-center gap-2 p-3.5 rounded-2xl border font-bold text-sm transition-all cursor-pointer ${
                  formData.paymentMethod === "Bank"
                    ? "bg-blue-600 text-white border-blue-600 shadow-md ring-2 ring-blue-500/30"
                    : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60"
                }`}
              >
                <Building2 size={18} />
                <span>Bank / Digital (بینک ادائیگی)</span>
              </button>

              <button
                type="button"
                onClick={() => setFormData(prev => ({
                  ...prev,
                  paymentMethod: "Credit",
                  paymentAccountId: "credit",
                  amountPaid: 0
                }))}
                className={`flex items-center justify-center gap-2 p-3.5 rounded-2xl border font-bold text-sm transition-all cursor-pointer ${
                  formData.paymentMethod === "Credit"
                    ? "bg-amber-600 text-white border-amber-600 shadow-md ring-2 ring-amber-500/30"
                    : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60"
                }`}
              >
                <CreditCard size={18} />
                <span>Credit / Vendor Khata (ادھار کھاتہ)</span>
              </button>
            </div>
          </div>

          {/* If Bank Selected: Choose Bank Dropdown */}
          {formData.paymentMethod === "Bank" && (
            <div className="p-4 bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 rounded-2xl space-y-2">
              <label className="text-[10px] font-black text-blue-700 dark:text-blue-400 uppercase tracking-widest flex items-center gap-1.5">
                <Building2 size={14} />
                <span>Select Bank Account (بینک اکاؤنٹ منتخب کریں)</span>
              </label>
              <select
                value={formData.paymentAccountId}
                onChange={e => setFormData(prev => ({ ...prev, paymentAccountId: e.target.value }))}
                className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-800 rounded-xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
              >
                {banks.map((b: any) => (
                  <option key={b._id || b.id} value={b._id || b.id}>
                    🏦 {b.name} {b.accountNo ? `(${b.accountNo})` : ""} - Current Bal: Rs. {Number(b.balance || 0).toLocaleString()}
                  </option>
                ))}
                {banks.length === 0 && (
                  <option value="bank">Default Bank Account</option>
                )}
              </select>
            </div>
          )}

          {/* Amount Paid & Balance Tracking */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                  Amount Paid (ادا کردہ رقم)
                </label>
                <button
                  type="button"
                  onClick={() => setFormData(prev => ({ ...prev, amountPaid: totalPKR }))}
                  className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Pay Full (مکمل ادا کریں)
                </button>
              </div>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">Rs.</span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={formData.amountPaid}
                  onChange={e => setFormData({ ...formData, amountPaid: Number(e.target.value) || 0 })}
                  className="w-full pl-10 pr-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-black text-slate-900 dark:text-white focus:border-emerald-500 outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                Payment Status
              </label>
              <div className={`w-full px-4 py-3 rounded-2xl text-sm font-black border flex items-center gap-2 ${
                balanceAfterPayment <= 0
                  ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                  : formData.amountPaid > 0
                  ? "bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                  : "bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800"
              }`}>
                <CheckCircle2 size={16} />
                <span>{balanceAfterPayment <= 0 ? "Fully Paid (مکمل ادا شدہ)" : formData.amountPaid > 0 ? "Partially Paid (جزوی ادائیگی)" : "Unpaid / Credit (مکمل ادھار)"}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                Remaining Balance (ادھار کھاتہ باقی)
              </label>
              <div className={`w-full px-4 py-3 rounded-2xl text-sm font-black ${
                balanceAfterPayment > 0
                  ? "bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800"
                  : "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
              }`}>
                Rs. {balanceAfterPayment.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Additional Information */}
        <section className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Remarks / Notes</label>
          <textarea rows={4} value={formData.notes} onChange={(e) => setFormData({...formData, notes: e.target.value})} placeholder="Internal notes..." className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 rounded-3xl text-sm font-medium focus:bg-white dark:focus:bg-slate-900 dark:bg-slate-900 focus:border-maroon-800 transition-all resize-none outline-none" />
        </section>
      </div>
    </div>
  );
}
