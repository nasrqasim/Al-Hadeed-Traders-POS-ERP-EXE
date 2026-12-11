"use client";

import { useState, useEffect } from "react";
import ItemSearchInput from "@/components/erp/ui/ItemSearchInput";
import ERPModal from "@/components/erp/ui/ERPModal";
import {
  Plus, 
  Trash2, 
  Save, 
  ArrowLeft, 
  X, 
  CheckCircle2, 
  FileText,
  User,
  Calendar,
  Wallet,
  Building,
  Tag,
  Receipt
} from "lucide-react";

interface NTIItem {
  id: string;
  itemId: string;
  itemCode?: string;
  description: string;
  cartons: number;
  gallons: number;
  liters: number;
  priceType: "Retail" | "Wholesale";
  unitPrice: number;
  discPercent: number;
  total: number;
}

interface NonTaxSaleInvoiceFormProps {
  onClose: () => void;
  initialData?: any;
}

export default function NonTaxSaleInvoiceForm({ onClose, initialData }: NonTaxSaleInvoiceFormProps) {
  const [items, setItems] = useState<NTIItem[]>(initialData?.lines?.map((l: any, index: number) => ({
    id: index.toString(),
    itemId: l.itemId?._id || l.itemId || "",
    itemCode: l.itemId?.code || "",
    description: l.description || "",
    cartons: l.cartons || l.qty || 0,
    gallons: l.gallons || 0,
    liters: l.liters || 0,
    priceType: l.priceType === "wholesale" ? "Wholesale" : "Retail",
    unitPrice: l.rate || 0,
    discPercent: l.discountPercent || 0,
    total: l.netAmount || 0
  })) || [
    { id: "1", itemId: "", itemCode: "", description: "", cartons: 1, gallons: 4, liters: 16, priceType: "Retail", unitPrice: 0, discPercent: 0, total: 0 }
  ]);
  
  const [formData, setFormData] = useState({
    invoiceNumber: initialData?.invoiceNo || "Auto-generated",
    invoiceDate: initialData?.date ? new Date(initialData.date).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
    status: initialData?.status || "draft",
    linkToDC: initialData?.linkedRef || "",
    linkToSO: initialData?.soRef || "",
    customerId: initialData?.partyId?._id || initialData?.partyId || "",
    dueDate: initialData?.dueDate ? new Date(initialData.dueDate).toISOString().split("T")[0] : "",
    paymentTerms: initialData?.paymentTerms || "",
    currency: "PKR",
    employeeId: initialData?.employeeId?._id || initialData?.employeeId || "",
    jobId: initialData?.jobId || "",
    locationId: initialData?.locationId?._id || initialData?.locationId || "",
    amountReceived: initialData?.amountReceived || 0,
    paymentAccountId: initialData?.paymentAccountId || "",
    notes: initialData?.notes || "",
    useAdvance: initialData?.useAdvance || false,
    advanceAmountUsed: initialData?.advanceAmountUsed || 0
  });

  const [availableItems, setAvailableItems] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [banks, setBanks] = useState<any[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [creditLimitPrompt, setCreditLimitPrompt] = useState<{
    status: string;
    assignedLimit: number;
    currentBalance: number;
    currentInvoiceAmount: number;
    projectedTotal: number;
  } | null>(null);

  const fetchData = async () => {
    try {
      const [itemsRes, partiesRes, employeesRes, locationsRes, accountsRes, banksRes] = await Promise.all([
        fetch("/api/items"),
        fetch("/api/parties"),
        fetch("/api/employees"),
        fetch("/api/locations"),
        fetch("/api/accounts"),
        fetch("/api/banks")
      ]);
      const [itemsJson, partiesJson, employeesJson, locationsJson, accountsJson, banksJson] = await Promise.all([
        itemsRes.json(),
        partiesRes.json(),
        employeesRes.json(),
        locationsRes.json(),
        accountsRes.json(),
        banksRes.json()
      ]);
      
      if (itemsJson.ok) setAvailableItems(itemsJson.data);
      if (partiesJson.ok) setCustomers(partiesJson.data.filter((p: any) => p.type === "Customer"));
      if (employeesJson.ok) setEmployees(employeesJson.data);
      if (locationsJson.ok) setLocations(locationsJson.data);
      if (accountsJson.ok) setAccounts(accountsJson.data);
      if (banksJson.ok) setBanks(banksJson.data);
    } catch (e) { console.error(e); }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const addItem = () => setItems([...items, { id: Date.now().toString(), itemId: "", itemCode: "", description: "", cartons: 1, gallons: 4, liters: 16, priceType: "Retail", unitPrice: 0, discPercent: 0, total: 0 }]);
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

  const updateItem = (id: string, field: keyof NTIItem, value: any) => {
    setItems(items.map(i => {
      if (i.id === id) {
        let updated = { ...i, [field]: value };
        
        if (field === "cartons" || field === "gallons" || field === "liters") {
          const selItem = availableItems.find(ai => ai._id === i.itemId);
          const isFltr = selItem?.name?.toLowerCase().includes("filter") || selItem?.name?.toLowerCase().includes("fliter");
          const galsInCtn = isFltr ? 1 : (selItem?.gallonsInCtn || 4);
          const ltrsInCtn = isFltr ? 1 : (selItem?.litersInCtn || 16);
          if (field === "cartons") {
            updated.gallons = value * galsInCtn;
            updated.liters = value * ltrsInCtn;
          } else if (field === "gallons") {
            updated.cartons = galsInCtn > 0 ? value / galsInCtn : 0;
            updated.liters = galsInCtn > 0 ? (value / galsInCtn) * ltrsInCtn : 0;
          } else if (field === "liters") {
            updated.cartons = ltrsInCtn > 0 ? value / ltrsInCtn : 0;
            updated.gallons = ltrsInCtn > 0 ? (value / ltrsInCtn) * galsInCtn : 0;
          }
        }

        if (field === "itemId") {
          const selected = availableItems.find(ai => ai._id === value);
          if (selected) {
            updated.itemCode = selected.code;
            updated.description = selected.name;
            updated.unitPrice = selected.retailRate || selected.rate || 0;
            const isFilter = selected.name?.toLowerCase().includes("filter") || selected.name?.toLowerCase().includes("fliter");
            const gallonsInCtn = isFilter ? 1 : (selected.gallonsInCtn || 4);
            const litersInCtn = isFilter ? 1 : (selected.litersInCtn || 16);
            updated.cartons = 1;
            updated.gallons = gallonsInCtn;
            updated.liters = litersInCtn;
          }
        }
        if (field === "priceType") {
          const selected = availableItems.find(ai => ai._id === updated.itemId);
          if (selected) {
            updated.unitPrice = value === "Retail" ? (selected.retailRate || 0) : (selected.wholesaleRate || 0);
          }
        }

        const base = (updated.cartons || 0) * (updated.unitPrice || 0);
        updated.total = base - (base * (updated.discPercent || 0) / 100);
        return updated;
      }
      return i;
    }));
  };

  const handleSave = async (status: string, bypassCreditCheck = false) => {
    if (isSaving) return;
    if (!formData.customerId) return alert("Please select a customer");
    if (items.some(i => !i.itemId)) return alert("Please select items for all rows");

    const isEdit = initialData && initialData._id;
    const cust = customers.find(c => c._id === formData.customerId);
    const isWalkIn = (cust?.name || cust?.companyName || "").toLowerCase().includes("walk-in");
    const amtRecvToSave = isWalkIn ? grandTotal : (Number(formData.amountReceived) || 0);
    const unpaidAddition = Math.max(0, grandTotal - amtRecvToSave - (formData.useAdvance ? Number(formData.advanceAmountUsed) || 0 : 0));

    if (!bypassCreditCheck && !isWalkIn && status.toLowerCase() !== "cancelled" && cust) {
      const assignedLimit = Number(cust.creditLimit) || 0;
      if (assignedLimit > 0) {
        const existingSavedDue = isEdit
          ? Math.max(0, (Number(initialData.totalAmount) || 0) - (Number(initialData.amountReceived) || 0) - (initialData.useAdvance ? Number(initialData.advanceAmountUsed) || 0 : 0))
          : 0;
        const currentBalance = Math.max(0, (Number(cust.balance) || 0) - existingSavedDue);
        const projectedTotal = currentBalance + unpaidAddition;
        if (projectedTotal > assignedLimit && unpaidAddition > 0) {
          setCreditLimitPrompt({
            status,
            assignedLimit,
            currentBalance,
            currentInvoiceAmount: unpaidAddition,
            projectedTotal,
          });
          return;
        }
      }
    }
    const payload = {
      ...formData,
      type: "non_tax_sale",
      invoiceNo: formData.invoiceNumber === "Auto-generated" ? `NTI-${Date.now().toString().slice(-6)}` : formData.invoiceNumber,
      partyId: formData.customerId,
      reference: formData.linkToDC,
      employeeId: formData.employeeId || undefined,
      locationId: formData.locationId || undefined,
      jobId: formData.jobId || undefined,
      lines: items.map(i => ({
        itemId: i.itemId,
        description: i.description,
        cartons: i.cartons,
        gallons: i.gallons,
        liters: i.liters,
        qty: i.cartons,
        rate: i.unitPrice,
        priceType: i.priceType.toLowerCase(),
        discountPercent: i.discPercent,
        netAmount: i.total
      })),
      subTotal,
      discountAmount: totalDiscount,
      totalAmount: grandTotal,
      amountReceived: amtRecvToSave,
      balance: unpaidAddition,
      isCreditBill: !isWalkIn && unpaidAddition > 0.01,
      paymentMethod: !isWalkIn && unpaidAddition > 0.01 && amtRecvToSave <= 0 ? "Credit" : (formData.paymentAccountId ? "Bank" : "Cash"),
      paymentAccountId: formData.paymentAccountId || (unpaidAddition > 0.01 && amtRecvToSave <= 0 ? "credit" : "cash"),
      status: status.toLowerCase() === "posted" && grandTotal > 0 && unpaidAddition <= 0.01 ? "paid" : status.toLowerCase(),
      useAdvance: formData.useAdvance,
      advanceAmountUsed: formData.useAdvance ? Number(formData.advanceAmountUsed) : 0
    };

    setIsSaving(true);
    try {
      const url = isEdit ? `/api/invoices/${initialData._id}` : "/api/invoices";
      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        alert(`Non-Tax Sale Invoice ${isEdit ? "updated" : "saved"} successfully!`);
        onClose();
      } else {
        const json = await res.json();
        alert("Error: " + (json.message || json.error));
      }
    } catch (e) {
      console.error(e);
      alert("Failed to save invoice");
    } finally {
      setIsSaving(false);
    }
  };

  const subTotal = items.reduce((sum, i) => sum + ((i.cartons || 0) * (i.unitPrice || 0)), 0);
  const totalDiscount = items.reduce((sum, i) => sum + (((i.cartons || 0) * (i.unitPrice || 0)) * (i.discPercent || 0) / 100), 0);
  const grandTotal = subTotal - totalDiscount;
  const selectedCustObj = customers.find(c => c._id === formData.customerId);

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
            <h1 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">Non-Tax Sale Invoice</h1>
          </div>
        </div>
        <div className="flex items-center space-x-3">
          <button type="button" onClick={onClose} disabled={isSaving} className="px-4 py-2 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 dark:bg-slate-800 rounded-lg flex items-center transition-all border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm disabled:opacity-50">
            <X size={16} className="mr-2" /> Cancel
          </button>
          <button type="button" onClick={() => !isSaving && handleSave("draft")} disabled={isSaving} className="px-4 py-2 text-sm font-bold text-white bg-maroon-800 hover:bg-maroon-900 rounded-lg flex items-center shadow-lg shadow-maroon-800/10 transition-all disabled:opacity-50">
            <Save size={16} className="mr-2" /> {isSaving ? "Saving..." : "Save Draft"}
          </button>
          <button type="button" onClick={() => !isSaving && handleSave("posted")} disabled={isSaving} className="px-4 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center shadow-lg shadow-emerald-600/10 transition-all disabled:opacity-50">
            <CheckCircle2 size={16} className="mr-2" /> {isSaving ? "Posting..." : "Post Invoice"}
          </button>
        </div>
      </div>

      <div className="max-w-[1600px] mx-auto p-8 space-y-8 pb-32">
        {/* Section 1: Billing Context */}
        <section className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 w-2 h-full bg-maroon-800" />
          <div className="flex items-center space-x-2 mb-8">
            <h2 className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">Billing Context</h2>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-4 gap-x-8 gap-y-6">
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Customer *</label>
              <select value={formData.customerId} onChange={(e) => setFormData({...formData, customerId: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all">
                <option value="">-- Select Customer --</option>
                {customers.map(c => (
                  <option key={c._id} value={c._id}>{c.companyName || c.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Invoice Date *</label>
              <input type="date" value={formData.invoiceDate} onChange={(e) => setFormData({...formData, invoiceDate: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Link Delivery Challan</label>
              <select value={formData.linkToDC} onChange={(e) => setFormData({...formData, linkToDC: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all">
                <option value="">Direct Billing</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Due Date</label>
              <input type="date" value={formData.dueDate} onChange={(e) => setFormData({...formData, dueDate: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Location</label>
              <select value={formData.locationId} onChange={(e) => setFormData({...formData, locationId: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm font-bold focus:border-maroon-800 outline-none transition-all">
                <option value="">-- Select Location --</option>
                {locations.map(l => (
                  <option key={l._id} value={l._id}>{l.name}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Section 2: Items */}
        <section className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden relative">
          <div className="absolute top-0 left-0 w-2 h-full bg-slate-400/20" />
          <div className="p-8 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50/30">
            <h3 className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">Billed Items</h3>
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
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest min-w-[250px]">Description</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-20 text-center">Ctns</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-20 text-center">Gals</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-20 text-center">Ltrs</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-28 text-center">Price Type</th>
                  <th className="px-8 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest w-32 text-center">Unit Price</th>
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
                    <td className="px-2 py-4 text-center">
                      <input type="number" value={item.cartons} onChange={(e) => updateItem(item.id, "cartons", parseFloat(e.target.value) || 0)} className="w-full bg-transparent text-sm font-black text-center focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all" />
                    </td>
                    <td className="px-2 py-4 text-center">
                      <input type="number" value={item.gallons} onChange={(e) => updateItem(item.id, "gallons", parseFloat(e.target.value) || 0)} className="w-full bg-transparent text-sm font-black text-center focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all" />
                    </td>
                    <td className="px-2 py-4 text-center">
                      <input type="number" value={item.liters} onChange={(e) => updateItem(item.id, "liters", parseFloat(e.target.value) || 0)} className="w-full bg-transparent text-sm font-black text-center focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all" />
                    </td>
                    <td className="px-4 py-4">
                      <select value={item.priceType} onChange={(e) => updateItem(item.id, "priceType", e.target.value as "Retail" | "Wholesale")} className="w-full bg-transparent text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 focus:outline-none border-b border-transparent focus:border-maroon-800/30 py-2 transition-all">
                        <option value="Retail">Retail</option>
                        <option value="Wholesale">Wholesale</option>
                      </select>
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
            <div className="w-full md:w-[450px] space-y-4">
              <div className="flex justify-between text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest px-2">
                <span>Gross Amount</span>
                <span>Rs. {subTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between text-[10px] font-black text-maroon-800 uppercase tracking-widest px-2">
                <span>Total Discount</span>
                <span>-Rs. {totalDiscount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="pt-6 border-t-2 border-slate-100 dark:border-slate-800 flex justify-between items-center px-2">
                <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-[0.2em]">Net Payable (PKR)</span>
                <span className="text-4xl font-black text-maroon-800 tracking-tighter">Rs. {grandTotal.toLocaleString(undefined, { minimumFractionDigits: 0 })}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Payment */}
        <section className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 w-2 h-full bg-emerald-600" />
          <div className="flex items-center space-x-2 mb-8">
            <Wallet size={20} className="text-emerald-600" />
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-[0.2em]">Payment Collection</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
            <div className="space-y-6">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Amount Received Now</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400 dark:text-slate-500">Rs.</span>
                  <input type="number" value={formData.amountReceived} onChange={(e) => setFormData({...formData, amountReceived: parseFloat(e.target.value) || 0})} className="w-full pl-12 pr-4 py-4 bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 rounded-2xl text-xl font-black focus:bg-white dark:focus:bg-slate-900 dark:bg-slate-900 focus:border-emerald-600 outline-none transition-all" />
                </div>
              </div>

              {selectedCustObj?.advanceStats && selectedCustObj.advanceStats.remainingAdvance > 0 && (
                <div className="bg-slate-100 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2 mt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500">Advance Balance:</span>
                    <span className="text-sm font-black text-emerald-600 font-mono">
                      PKR {Math.round(selectedCustObj.advanceStats.remainingAdvance).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-bold text-slate-800 dark:text-white">
                      <input
                        type="checkbox"
                        checked={formData.useAdvance}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          const toUse = checked ? Math.min(grandTotal, selectedCustObj.advanceStats.remainingAdvance) : 0;
                          setFormData({
                            ...formData,
                            useAdvance: checked,
                            advanceAmountUsed: toUse
                          });
                        }}
                        className="rounded accent-emerald-500"
                      />
                      Use Advance Balance
                    </label>
                    {formData.useAdvance && (
                      <input
                        type="number"
                        value={formData.advanceAmountUsed}
                        max={Math.min(grandTotal, selectedCustObj.advanceStats.remainingAdvance)}
                        onChange={(e) => {
                          const val = Math.min(
                            Math.min(grandTotal, selectedCustObj.advanceStats.remainingAdvance),
                            Math.max(0, Number(e.target.value) || 0)
                          );
                          setFormData({
                            ...formData,
                            advanceAmountUsed: val
                          });
                        }}
                        className="w-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-right font-black font-mono outline-none"
                      />
                    )}
                  </div>
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Payment Account / Channel</label>
                <select value={formData.paymentAccountId} onChange={(e) => setFormData({...formData, paymentAccountId: e.target.value})} className="w-full px-4 py-4 bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 rounded-2xl text-sm font-bold focus:bg-white dark:focus:bg-slate-900 dark:bg-slate-900 focus:border-emerald-600 outline-none transition-all">
                  <option value="">-- Choose Account / Bank --</option>
                  <optgroup label="💵 Cash & General Accounts">
                    {accounts.map(acc => (
                      <option key={acc._id} value={acc._id}>{acc.name}</option>
                    ))}
                  </optgroup>
                  {banks.length > 0 && (
                    <optgroup label="🏦 Bank Accounts">
                      {banks.map(b => (
                        <option key={b._id} value={b._id}>{b.bankName} - {b.accountTitle || b.accountNumber}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Notes & Remarks</label>
              <textarea rows={6} value={formData.notes} onChange={(e) => setFormData({...formData, notes: e.target.value})} placeholder="Internal notes or billing remarks..." className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 rounded-3xl text-sm font-medium focus:bg-white dark:focus:bg-slate-900 dark:bg-slate-900 focus:border-maroon-800 transition-all resize-none outline-none" />
            </div>
          </div>
        </section>
      </div>

      {creditLimitPrompt && (
        <ERPModal
          isOpen={Boolean(creditLimitPrompt)}
          onClose={() => setCreditLimitPrompt(null)}
          title="⚠️ Credit Limit Increase"
          size="md"
        >
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                This will increase the balance of party above the assigned credit limit.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-[#334155] bg-slate-50 dark:bg-[#243247] divide-y divide-slate-200 dark:divide-[#334155] text-xs font-bold">
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-slate-600 dark:text-[#94A3B8]">🛡️ Assigned Credit Limit:</span>
                <span className="font-black text-slate-900 dark:text-[#F8FAFC] font-mono">PKR {Math.round(creditLimitPrompt.assignedLimit).toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-slate-600 dark:text-[#94A3B8]">💰 Current Balance:</span>
                <span className="font-black text-slate-900 dark:text-[#F8FAFC] font-mono">PKR {Math.round(creditLimitPrompt.currentBalance).toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-slate-600 dark:text-[#94A3B8]">🧾 Current Invoice Amount:</span>
                <span className="font-black text-sky-700 dark:text-[#38BDF8] font-mono">+ PKR {Math.round(creditLimitPrompt.currentInvoiceAmount).toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 bg-rose-50/70 dark:bg-rose-950/30 rounded-b-xl">
                <span className="font-black text-rose-800 dark:text-rose-300">🧮 Total Balance After This Invoice:</span>
                <span className="font-black text-base text-rose-700 dark:text-rose-400 font-mono">PKR {Math.round(creditLimitPrompt.projectedTotal).toLocaleString()}</span>
              </div>
            </div>
            <p className="text-xs font-black text-slate-700 dark:text-[#E2E8F0] text-center">Do you want to continue?</p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCreditLimitPrompt(null)}
                className="px-5 py-2.5 rounded-xl text-xs font-black bg-slate-200 hover:bg-slate-300 dark:bg-[#243247] dark:hover:bg-[#2B3A52] text-slate-800 dark:text-[#F8FAFC] border border-slate-300 dark:border-[#334155]"
              >
                ❌ No
              </button>
              <button
                type="button"
                onClick={() => {
                  const statusToSave = creditLimitPrompt.status;
                  setCreditLimitPrompt(null);
                  handleSave(statusToSave, true);
                }}
                className="px-5 py-2.5 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg"
              >
                ✅ Yes
              </button>
            </div>
          </div>
        </ERPModal>
      )}
    </div>
  );
}
