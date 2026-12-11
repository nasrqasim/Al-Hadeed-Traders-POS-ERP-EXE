"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import PrintTemplate from "@/components/print/PrintTemplate";
import ItemSearchInput from "@/components/erp/ui/ItemSearchInput";
import CustomerModal from "@/components/erp/maintain/CustomerModal";
import ERPModal from "@/components/erp/ui/ERPModal";
import { rankAndFilterCustomers } from "@/lib/partySearch";
import { 
  Plus, 
  Trash2, 
  Save, 
  X, 
  CheckCircle2, 
  Printer, 
  Search, 
  ChevronLeft, 
  ChevronRight, 
  PlusCircle, 
  History, 
  FileText, 
  Undo, 
  Settings, 
  Package,
  User,
  AlertCircle,
  ArrowRightLeft,
  ArrowLeft
} from "lucide-react";

interface SRItem {
  id: string;
  itemId: string;
  itemCode: string;
  description: string;
  cartons: number;
  gallons?: number;
  liters?: number;
  ratePerCtn: number;
  grossAmount: number;
  netAmount: number;
  reason: string;
}

interface SaleReturnFormProps {
  onClose: () => void;
  initialData?: any;
}

function ToolbarButton({ icon, label, onClick }: { icon: React.ReactNode, label: string, onClick?: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center justify-center p-1 min-w-[70px] hover:bg-[#d1d5db] rounded transition-all group">
      <div className="text-slate-600 group-hover:scale-110 transition-transform">{icon}</div>
      <span className="text-[9px] font-bold mt-1 text-slate-700 group-hover:text-black">{label}</span>
    </button>
  );
}

export default function SaleReturnForm({ onClose, initialData }: SaleReturnFormProps) {
  // Form State
  const [formData, setFormData] = useState({
    serialNo: initialData?.invoiceNo || `SR-${Date.now().toString().slice(-6)}`,
    date: initialData?.date ? new Date(initialData.date).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
    invoiceType: initialData?.invoiceType || "Sales Return",
    invoiceRef: initialData?.reference || "",
    vehicleNo: initialData?.regNo || "",
    rangeKms: initialData?.rangeKms || 0,
    termsOfPayment: initialData?.paymentTerms || "Cash",
    isCancelled: initialData?.isCancelled || false,
    isWholesale: initialData?.isWholesale || false,
    isRetail: initialData?.isRetail || true,
    isOnCredit: initialData?.isCreditBill || false,
    startKms: initialData?.startKms || 0,
    endKms: initialData?.endKms || 0,
    oilGaugeLimit: initialData?.oilGaugeLimit || 0,
    status: initialData?.status || "returned",
    
    // Customer
    customerId: initialData?.partyId?._id || initialData?.partyId || "",
    customerCode: initialData?.partyId?.code || "",
    customerName: initialData?.partyId?.name || "",
    customerAddress: initialData?.partyId?.address || "",
    customerTelephone: initialData?.partyId?.phone || "",
    customerBalance: initialData?.partyId?.balance || 0.00,
    
    // Bottom Section
    locationId: initialData?.locationId?._id || initialData?.locationId || "",
    jobNo: initialData?.jobId?.code || "",
    employeeRef: initialData?.employeeId?._id || initialData?.employeeId || "",
    remarks: initialData?.notes || "",
    
    // Totals
    additionalDiscount: initialData?.discountAmount || 0,
    carService: initialData?.carService || 0,
    carServiceDiscount: initialData?.carServiceDiscount || 0,
    amountReceived: initialData?.amountReceived || 0
  });

  const [printData, setPrintData] = useState<any>(null);
  const isInitializedRef = useRef(false);
  const [showCustomerModal, setShowCustomerModal] = useState(false);

  const handleSaveCustomer = async (newCustomerData: any) => {
    try {
      const res = await fetch("/api/parties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newCustomerData,
          type: "Customer",
          companyName: newCustomerData.name
        })
      });
      const data = await res.json();
      if (data.ok) {
        const savedCustomer = data.data;
        setFormData(prev => ({
          ...prev,
          customerId: savedCustomer._id,
          customerName: savedCustomer.name,
          customerCode: savedCustomer.code,
          customerAddress: savedCustomer.address,
          customerTelephone: savedCustomer.phone,
          customerBalance: 0
        }));
        alert("Customer created and selected successfully!");
        fetchData();
      } else {
        alert("Failed to save customer: " + (data.message || "Unknown error"));
      }
    } catch (e: any) {
      console.error(e);
      alert("Error occurred while saving customer: " + e.message);
    }
  };



  const [items, setItems] = useState<SRItem[]>(() => {
    if (initialData?.lines && initialData.lines.length > 0) {
      return initialData.lines.map((l: any, i: number) => ({
        id: i.toString(),
        itemId: l.itemId?._id || l.itemId,
        itemCode: l.itemId?.code || "",
        description: l.description || "",
        cartons: l.cartons || l.qty || 0,
        ratePerCtn: l.rate || 0,
        grossAmount: l.grossAmount || 0,
        netAmount: l.netAmount || 0,
        reason: l.notes || ""
      }));
    }
    return [{
      id: "1",
      itemId: "",
      itemCode: "",
      description: "",
      cartons: 0,
      ratePerCtn: 0,
      grossAmount: 0,
      netAmount: 0,
      reason: ""
    }];
  });

  const [selectedLineId, setSelectedLineId] = useState<string | null>("1");
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [availableItems, setAvailableItems] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [allCustomers, setAllCustomers] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);

  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [itemHistory, setItemHistory] = useState<any[]>([]);

  const [banks, setBanks] = useState<any[]>([]);

  const fetchData = useCallback(async () => {
    try {
      const [itemsRes, partiesRes, locsRes, empsRes, banksRes] = await Promise.all([
        fetch("/api/items"),
        fetch("/api/parties"),
        fetch("/api/locations"),
        fetch("/api/employees"),
        fetch("/api/banks")
      ]);
      const [itemsData, partiesData, locsData, empsData, banksData] = await Promise.all([
        itemsRes.json(),
        partiesRes.json(),
        locsRes.json(),
        empsRes.json(),
        banksRes.json()
      ]);
      if (itemsData.ok) setAvailableItems(itemsData.data);
      if (partiesData.ok) {
        // Exclude deleted/inactive customers
        const activeCustomers = partiesData.data.filter((p: any) => 
          p.type === "Customer" && 
          p.status?.toLowerCase() === "active" && 
          !p.isDeleted && 
          !p.deleted
        );
        setCustomers(activeCustomers);
        setAllCustomers(activeCustomers);

        if (!isInitializedRef.current && !initialData) {
          const defaultCust = activeCustomers.find((c: any) => 
            c.name.toLowerCase() === "walk-in cash customer" || 
            c.name.toLowerCase() === "walk-in(cash) customer" ||
            c.name.toLowerCase().includes("walk-in")
          );
          if (defaultCust) {
            setFormData(prev => ({
              ...prev,
              customerId: defaultCust._id,
              customerName: defaultCust.name,
              customerCode: defaultCust.code,
              customerAddress: defaultCust.address || "",
              customerTelephone: defaultCust.phone || "",
              customerBalance: defaultCust.balance || 0
            }));
          }
          isInitializedRef.current = true;
        }
      }
      if (locsData.ok) setLocations(locsData.data);
      if (empsData.ok) setEmployees(empsData.data);
      if (banksData.ok) setBanks(banksData.data);
    } catch (e) { console.error(e); }
  }, [initialData]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Debounced search for customers when user types
  useEffect(() => {
    if (!showCustomerSearch) return;
    
    const query = formData.customerName;
    if (!query) {
      setCustomers(allCustomers);
      return;
    }
    const delay = 200;
    
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/parties/search?q=${encodeURIComponent(query)}`);
        const json = await res.json();
        if (json.ok) {
          setCustomers(json.data);
        }
      } catch (e) {
        console.error("Error searching customers:", e);
      }
    }, delay);
    
    return () => clearTimeout(timer);
  }, [formData.customerName, showCustomerSearch, allCustomers]);

  // Track currently edited invoice ID
  const [currentInvoiceId, setCurrentInvoiceId] = useState(initialData?._id || "");

  // Sync customer details when customer ID changes via selection
  useEffect(() => {
    if (allCustomers.length > 0 && formData.customerId) {
      const currentCust = allCustomers.find(c => c._id === formData.customerId);
      if (currentCust) {
        setFormData(prev => ({
          ...prev,
          customerBalance: currentCust.balance || 0,
          customerCode: currentCust.code || prev.customerCode,
          customerAddress: currentCust.address || prev.customerAddress,
          customerTelephone: currentCust.phone || prev.customerTelephone
        }));
      }
    }
  }, [allCustomers, formData.customerId]);

  const [showPrevInvoicesModal, setShowPrevInvoicesModal] = useState(false);
  const [prevInvoices, setPrevInvoices] = useState<any[]>([]);
  const [isLoadingPrevInvoices, setIsLoadingPrevInvoices] = useState(false);
  const [selectedPrevInvoice, setSelectedPrevInvoice] = useState<any | null>(null);
  
  const [prevInvoiceHistory, setPrevInvoiceHistory] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  
  const [showReceivePaymentDialog, setShowReceivePaymentDialog] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"Cash" | "Bank">("Cash");
  const [payBankId, setPayBankId] = useState("");
  const [payRemarks, setPayRemarks] = useState("");
  const [payDate, setPayDate] = useState("");
  const [isPostingPayment, setIsPostingPayment] = useState(false);
  const [prevInvoiceSearchQuery, setPrevInvoiceSearchQuery] = useState("");

  const fetchPrevInvoices = useCallback(async () => {
    if (!formData.customerId) return;
    setIsLoadingPrevInvoices(true);
    try {
      const res = await fetch(`/api/invoices?partyId=${formData.customerId}`);
      const json = await res.json();
      if (json.ok) {
        setPrevInvoices(json.data.filter((i: any) => i.type === "sale_return" || i.type === "non_tax_sale_return"));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingPrevInvoices(false);
    }
  }, [formData.customerId]);

  useEffect(() => {
    if (showPrevInvoicesModal && formData.customerId) {
      fetchPrevInvoices();
    }
  }, [showPrevInvoicesModal, formData.customerId, fetchPrevInvoices]);

  const fetchPaymentHistory = useCallback(async (invoiceId: string) => {
    setIsLoadingHistory(true);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/payment`);
      const json = await res.json();
      if (json.ok) {
        setPrevInvoiceHistory(json.data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (selectedPrevInvoice?._id) {
      fetchPaymentHistory(selectedPrevInvoice._id);
    } else {
      setPrevInvoiceHistory([]);
    }
  }, [selectedPrevInvoice, fetchPaymentHistory]);

  const handlePostPayment = async () => {
    if (!selectedPrevInvoice) return;
    const amountNum = Number(payAmount) || 0;
    if (amountNum <= 0) {
      alert("Please enter a valid payment amount.");
      return;
    }
    const outstanding = (selectedPrevInvoice.totalAmount || 0) - (selectedPrevInvoice.amountReceived || 0);
    if (amountNum > outstanding) {
      alert("Payment amount cannot exceed the outstanding balance.");
      return;
    }

    setIsPostingPayment(true);
    try {
      const res = await fetch(`/api/invoices/${selectedPrevInvoice._id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amountNum,
          paymentMethod: payMethod,
          bankId: payMethod === "Bank" ? payBankId : undefined,
          date: payDate || new Date().toISOString().split("T")[0],
          remarks: payRemarks
        })
      });
      const json = await res.json();
      if (json.ok) {
        alert("Payment processed successfully!");
        setShowReceivePaymentDialog(false);
        setPayAmount("");
        setPayRemarks("");
        // Refresh invoices and history
        await fetchPrevInvoices();
        const updatedInvoice = await fetch(`/api/invoices/${selectedPrevInvoice._id}`).then(r => r.json());
        if (updatedInvoice.ok) {
          setSelectedPrevInvoice(updatedInvoice.data);
        }
        fetchData();
      } else {
        alert("Failed to save payment: " + (json.message || "Unknown error"));
      }
    } catch (e: any) {
      console.error(e);
      alert("Error saving payment: " + e.message);
    } finally {
      setIsPostingPayment(false);
    }
  };

  const handleEditInvoiceFromModal = (inv: any) => {
    if (inv.status?.toLowerCase() === "posted" || inv.status?.toLowerCase() === "returned" || inv.status?.toLowerCase() === "paid") {
      const pin = prompt("This return invoice is POSTED. Please enter Supervisor PIN to edit:");
      if (pin !== "1234") {
        alert("Invalid PIN. Unauthorized to edit posted returns.");
        return;
      }
    }

    setCurrentInvoiceId(inv._id);
    setFormData({
      serialNo: inv.invoiceNo,
      date: inv.date ? new Date(inv.date).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
      invoiceType: inv.invoiceType || "Sales Return",
      invoiceRef: inv.reference || "",
      vehicleNo: inv.regNo || "",
      rangeKms: inv.rangeKms || 0,
      termsOfPayment: inv.paymentTerms || "Cash",
      isCancelled: inv.isCancelled || false,
      isWholesale: inv.isWholesale || false,
      isRetail: inv.isRetail || true,
      isOnCredit: inv.isCreditBill || false,
      startKms: inv.startKms || 0,
      endKms: inv.endKms || 0,
      oilGaugeLimit: inv.oilGaugeLimit || 0,
      status: inv.status || "returned",
      
      customerId: inv.partyId?._id || inv.partyId || "",
      customerCode: inv.partyId?.code || "",
      customerName: inv.partyId?.name || "",
      customerAddress: inv.partyId?.address || "",
      customerTelephone: inv.partyId?.phone || "",
      customerBalance: inv.partyId?.balance || 0.00,
      
      locationId: inv.locationId?._id || inv.locationId || "",
      jobNo: inv.jobId?.code || "",
      employeeRef: inv.employeeId?._id || inv.employeeId || "",
      remarks: inv.notes || "",
      
      additionalDiscount: inv.discountAmount || 0,
      carService: inv.carService || 0,
      carServiceDiscount: inv.carServiceDiscount || 0,
      amountReceived: inv.amountReceived || 0
    });

    if (inv.lines && inv.lines.length > 0) {
      setItems(inv.lines.map((l: any, idx: number) => ({
        id: idx.toString(),
        itemId: l.itemId?._id || l.itemId,
        itemCode: l.itemId?.code || "",
        description: l.itemId?.name || "",
        cartons: l.cartons || l.qty || 0,
        gallons: l.gallons || 0,
        liters: l.liters || 0,
        ratePerCtn: l.rate || 0,
        grossAmount: l.grossAmount || 0,
        netAmount: l.netAmount || 0,
        reason: l.description || ""
      })));
    }

    setShowPrevInvoicesModal(false);
  };

  const [activeCustomerIndex, setActiveCustomerIndex] = useState(0);
  const customerListRef = useRef<HTMLDivElement>(null);

  const displayedCustomers = useMemo(() => {
    if (!showCustomerSearch) return [];
    const searchQuery = formData.customerId ? "" : formData.customerName;
    return rankAndFilterCustomers(allCustomers.length > 0 ? allCustomers : customers, searchQuery, 500);
  }, [showCustomerSearch, formData.customerId, formData.customerName, allCustomers, customers]);

  useEffect(() => {
    setActiveCustomerIndex(0);
  }, [displayedCustomers.length]);

  useEffect(() => {
    if (showCustomerSearch && customerListRef.current) {
      const container = customerListRef.current;
      const activeItem = container.children[activeCustomerIndex] as HTMLElement;
      if (activeItem) {
        const containerTop = container.scrollTop;
        const containerBottom = containerTop + container.clientHeight;
        const elemTop = activeItem.offsetTop;
        const elemBottom = elemTop + activeItem.clientHeight;

        if (elemTop < containerTop) {
          container.scrollTo({ top: elemTop, behavior: "smooth" });
        } else if (elemBottom > containerBottom) {
          container.scrollTo({ top: elemBottom - container.clientHeight, behavior: "smooth" });
        }
      }
    }
  }, [activeCustomerIndex, showCustomerSearch]);

  const handleCustomerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showCustomerSearch) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        setShowCustomerSearch(true);
        e.preventDefault();
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveCustomerIndex(prev => 
        prev < displayedCustomers.length - 1 ? prev + 1 : prev
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveCustomerIndex(prev => (prev > 0 ? prev - 1 : 0));
    } else if (e.key === "PageDown") {
      e.preventDefault();
      setActiveCustomerIndex(prev => 
        Math.min(displayedCustomers.length - 1, prev + 5)
      );
    } else if (e.key === "PageUp") {
      e.preventDefault();
      setActiveCustomerIndex(prev => Math.max(0, prev - 5));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const selected = displayedCustomers[activeCustomerIndex];
      if (selected) {
        setFormData(prev => ({
          ...prev,
          customerId: selected._id,
          customerName: selected.name,
          customerCode: selected.code,
          customerAddress: selected.address || "",
          customerTelephone: selected.phone || "",
          customerBalance: selected.balance || 0
        }));
        setShowCustomerSearch(false);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setShowCustomerSearch(false);
    }
  };

  const handlePriceTypeChange = (isWholesale: boolean) => {
    setFormData({ ...formData, isWholesale, isRetail: !isWholesale });
    setItems(prev => prev.map(i => {
      const item = availableItems.find(ai => ai._id === i.itemId);
      if (item) {
        const ratePerCtn = isWholesale ? (item.wholesaleRate || item.rate || 0) : (item.retailRate || item.rate || 0);
        const qty = (Number(i.cartons) || 0) + (Number(i.gallons) || 0) + (Number(i.liters) || 0);
        const grossAmount = qty * ratePerCtn;
        const netAmount = grossAmount;
        return { ...i, ratePerCtn, grossAmount, netAmount };
      }
      return i;
    }));
  };

  const addItem = () => {
    const newItem = { id: Date.now().toString(), itemId: "", itemCode: "", description: "", cartons: 0, gallons: 0, liters: 0, ratePerCtn: 0, grossAmount: 0, netAmount: 0, reason: "" };
    setItems([...items, newItem]);
    setSelectedLineId(newItem.id);
  };

  const removeItem = (id: string) => {
    if (items.length > 1) {
      setItems(items.filter(i => i.id !== id));
      if (selectedLineId === id) setSelectedLineId(items[0].id);
    }
  };

  const updateItem = (id: string, field: keyof SRItem, value: any) => {
    setItems(items.map(i => {
      if (i.id === id) {
        const updated = { ...i, [field]: value };
        if (field === "itemCode") {
          updated.itemId = "";
          updated.description = "";
        }
        const item = availableItems.find(ai => ai._id === (field === "itemId" ? value : i.itemId));

        const isFilter = item && (
          item.name?.toLowerCase().includes("filter") || 
          item.name?.toLowerCase().includes("fliter") ||
          updated.description?.toLowerCase().includes("filter") ||
          updated.description?.toLowerCase().includes("fliter")
        );
        const gallonsInCtn = isFilter ? 1 : (item?.gallonsInCtn || 4);
        const litersInCtn = isFilter ? 1 : (item?.litersInCtn || 16);

        if (field === "cartons") {
          updated.gallons = value * gallonsInCtn;
          updated.liters = value * litersInCtn;
        } else if (field === "gallons") {
          updated.cartons = gallonsInCtn > 0 ? value / gallonsInCtn : 0;
          updated.liters = gallonsInCtn > 0 ? (value / gallonsInCtn) * litersInCtn : 0;
        } else if (field === "liters") {
          updated.cartons = litersInCtn > 0 ? value / litersInCtn : 0;
          updated.gallons = litersInCtn > 0 ? (value / litersInCtn) * gallonsInCtn : 0;
        }

        if (field === "cartons" || field === "gallons" || field === "liters" || field === "ratePerCtn" || field === "itemId") {
          const qty = Number(updated.cartons) || 0;
          const grossAmt = qty * (Number(updated.ratePerCtn) || 0);
          updated.grossAmount = Math.round(grossAmt);
          updated.netAmount = Math.round(grossAmt);
        }

        if (field === "itemId" && item) {
          updated.itemCode = item.code;
          updated.description = item.name;
          updated.ratePerCtn = formData.isWholesale ? (item.wholesaleRate || item.rate || 0) : (item.retailRate || item.rate || 0);
          
          updated.cartons = 1;
          const isFilterNow = item.name?.toLowerCase().includes("filter") || item.name?.toLowerCase().includes("fliter");
          const defaultGals = isFilterNow ? 1 : (item.gallonsInCtn || 4);
          const defaultLtrs = isFilterNow ? 1 : (item.litersInCtn || 16);
          updated.gallons = defaultGals;
          updated.liters = defaultLtrs;

          const qty = Number(updated.cartons) || 0;
          const grossAmt = qty * (Number(updated.ratePerCtn) || 0);
          updated.grossAmount = Math.round(grossAmt);
          updated.netAmount = Math.round(grossAmt);
        }
        return updated;
      }
      return i;
    }));
  };

  const grossTotal = useMemo(() => items.reduce((acc, curr) => acc + curr.grossAmount, 0), [items]);
  const netTotal = useMemo(() => {
    const serviceAmt = Math.max(0, Number(formData.carService) || 0);
    const serviceDisc = Math.min(serviceAmt, Math.max(0, Number(formData.carServiceDiscount) || 0));
    const maxAddDisc = grossTotal + serviceAmt - serviceDisc;
    const addDisc = Math.min(maxAddDisc, Math.max(0, Number(formData.additionalDiscount) || 0));
    
    const calculated = grossTotal + serviceAmt - serviceDisc - addDisc;
    return Math.max(0, calculated);
  }, [grossTotal, formData.carService, formData.carServiceDiscount, formData.additionalDiscount]);

  const balanceAmount = netTotal - Number(formData.amountReceived);

  const displayBalance = useMemo(() => {
    const name = formData.customerName || "";
    if (name.toLowerCase().includes("walk-in")) {
      return "0.00";
    }
    const bal = formData.customerBalance;
    if (bal === 0) return "0.00";
    if (bal > 0) {
      return `${bal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Cr`;
    } else {
      return `${Math.abs(bal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Dr`;
    }
  }, [formData.customerName, formData.customerBalance]);

  const handleSave = useCallback(async (status: string) => {
    if (formData.isOnCredit && (!formData.customerId || formData.customerName.toLowerCase().includes("walk-in"))) {
      alert("Customer selection is required for credit returns. Credit returns cannot be made to Walk-in Cash Customer.");
      return;
    }

    const outstanding = netTotal - Number(formData.amountReceived);
    if (outstanding < 0) {
      alert("Refund amount cannot exceed the net return amount.");
      return;
    }

    const payload = {
      ...initialData,
      invoiceNo: formData.serialNo,
      type: "sale_return",
      date: formData.date,
      partyId: formData.customerId || null,
      reference: formData.invoiceRef,
      regNo: formData.vehicleNo,
      rangeKms: formData.rangeKms,
      startKms: formData.startKms,
      endKms: formData.endKms,
      oilGaugeLimit: formData.oilGaugeLimit,
      locationId: formData.locationId || null,
      employeeId: formData.employeeRef || null,
      notes: formData.remarks,
      lines: items.filter(l => l.itemId).map(l => ({
        itemId: l.itemId,
        description: l.reason,
        cartons: l.cartons || 0,
        gallons: l.gallons || 0,
        liters: l.liters || 0,
        rate: l.ratePerCtn || 0,
        grossAmount: l.grossAmount || 0,
        netAmount: l.netAmount || 0
      })),
      subTotal: grossTotal,
      discountAmount: Number(formData.additionalDiscount),
      carService: Number(formData.carService) || 0,
      carServiceDiscount: Number(formData.carServiceDiscount) || 0,
      totalAmount: netTotal,
      amountReceived: Number(formData.amountReceived) || 0,
      status: status
    };

    try {
      const res = await fetch(currentInvoiceId ? `/api/invoices/${currentInvoiceId}` : "/api/invoices", {
        method: currentInvoiceId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        alert("Sale Return saved successfully!");
        if (confirm("Do you want to print the receipt?")) {
          setPrintData({
            invoiceNo: payload.invoiceNo,
            date: payload.date,
            customer: formData.customerName || "Walk-in Customer",
            linkedRef: payload.reference,
            total: payload.totalAmount,
            subtotal: payload.subTotal,
            taxAmount: 0,
            discountAmount: payload.discountAmount,
            carService: payload.carService,
            carServiceDiscount: payload.carServiceDiscount,
            regNo: payload.regNo,
            startKms: payload.startKms,
            endKms: payload.endKms,
            rangeKms: payload.rangeKms,
            lines: items.filter(l => l.itemId).map(l => ({
              description: l.description,
              cartons: l.cartons || 0,
              gallons: l.gallons || 0,
              liters: l.liters || 0,
              rate: l.ratePerCtn || 0,
              netAmount: l.netAmount || 0
            }))
          });
        } else {
          onClose();
        }
      } else {
        const text = await res.text();
        try {
          const error = JSON.parse(text);
          alert("Failed to save return: " + (error.message || "Unknown error"));
        } catch {
          alert("Failed to save return. Server returned error: " + text.substring(0, 150));
        }
      }
    } catch (e: any) { 
      console.error(e); 
      alert("Error occurred while saving: " + e.message);
    }
  }, [formData, items, grossTotal, netTotal, initialData, currentInvoiceId, onClose]);

  const selectedItemDetails = useMemo(() => {
    if (previewItemId) return availableItems.find(i => i._id === previewItemId) || null;
    const line = items.find(l => l.id === selectedLineId);
    if (!line || !line.itemId) return null;
    return availableItems.find(i => i._id === line.itemId);
  }, [previewItemId, selectedLineId, items, availableItems]);

  useEffect(() => {
    async function fetchHistory() {
      if (!selectedItemDetails?._id) {
        setItemHistory([]);
        return;
      }
      try {
        const res = await fetch(`/api/invoices?type=sale`);
        const data = await res.json();
        if (data.ok) {
          const records: any[] = [];
          data.data.forEach((inv: any) => {
            const line = inv.lines?.find((l: any) => (l.itemId?._id || l.itemId) === selectedItemDetails._id);
            if (line) {
              const qtyParts = [];
              if (line.cartons) qtyParts.push(`${line.cartons}C`);
              if (line.gallons) qtyParts.push(`${line.gallons}G`);
              if (line.liters) qtyParts.push(`${line.liters}L`);
              records.push({
                invoiceNo: inv.invoiceNo,
                date: new Date(inv.date).toLocaleDateString(),
                customer: inv.partyId?.name || "Walk-in",
                quantity: qtyParts.join(", ") || "0",
                rate: line.rate || 0,
                amount: line.netAmount || 0
              });
            }
          });
          setItemHistory(records.slice(0, 5));
        }
      } catch (e) {
        console.error("Failed to fetch history", e);
      }
    }
    fetchHistory();
  }, [selectedItemDetails?._id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 's') {
        e.preventDefault();
        handleSave("posted");
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSave]);



  return (
    <div className="flex flex-col h-screen bg-[#f3f4f6] text-[#333] font-sans overflow-hidden">
      {/* Top Toolbar */}
      <div className="bg-[#e5e7eb] border-b border-[#cbd5e1] p-1 flex items-center gap-1 shadow-sm overflow-x-auto no-scrollbar">
        <ToolbarButton icon={<Plus size={16} />} label="New Customer" onClick={() => setShowCustomerModal(true)} />
        <ToolbarButton icon={<Package size={16} />} label="New Item" />
        <div className="w-[1px] h-6 bg-[#cbd5e1] mx-1" />
        <ToolbarButton icon={<PlusCircle size={16} />} label="Add" onClick={addItem} />
        <ToolbarButton icon={<Save size={16} className="text-blue-600" />} label="Save (Ctrl+S)" onClick={() => handleSave("posted")} />
        <ToolbarButton icon={<X size={16} className="text-red-600" />} label="Cancel" onClick={onClose} />
        <ToolbarButton icon={<Trash2 size={16} />} label="Delete" />
      </div>

      <div className="flex-1 overflow-auto p-4 space-y-4">
        <div className="grid grid-cols-12 gap-4">
          {/* Left Panel */}
          <div className="col-span-12 lg:col-span-7 bg-white p-4 rounded border border-[#cbd5e1] shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b pb-2 mb-2">
              <h2 className="text-xl font-bold text-slate-700 uppercase">RETURN SALES INVOICE</h2>
              <div className="px-4 py-1 rounded-full border-2 text-xs font-black uppercase tracking-widest border-orange-500 text-orange-500">
                {formData.status.toUpperCase()}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-8 gap-y-3">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold w-24">Serial No</label>
                  <div className="flex items-center flex-1 border border-[#cbd5e1] rounded overflow-hidden">
                    <button className="px-2 bg-slate-100 hover:bg-slate-200 border-r"><ChevronLeft size={14}/></button>
                    <input type="text" value={formData.serialNo} className="flex-1 text-center font-bold text-blue-600 outline-none" readOnly />
                    <button className="px-2 bg-slate-100 hover:bg-slate-200 border-l"><ChevronRight size={14}/></button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold w-24">Date</label>
                  <input type="date" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs outline-none" />
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold w-24">Against Inv#</label>
                  <input type="text" value={formData.invoiceRef} onChange={e => setFormData({...formData, invoiceRef: e.target.value})} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs outline-none" placeholder="SI-XXXX" />
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold w-24">Vehicle No</label>
                  <input type="text" value={formData.vehicleNo} onChange={e => setFormData({...formData, vehicleNo: e.target.value})} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs outline-none" />
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold w-24">Range KMs</label>
                  <input type="number" value={formData.rangeKms} onChange={e => { const range = Math.max(0, Number(e.target.value) || 0); setFormData({...formData, rangeKms: range, endKms: formData.startKms + range}); }} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs outline-none" />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap gap-4 border-b pb-2">
                  <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={formData.isCancelled} onChange={e => setFormData({...formData, isCancelled: e.target.checked})} /> Cancel</label>
                  <label className="flex items-center gap-2 text-xs font-bold"><input type="radio" checked={formData.isWholesale} onChange={() => handlePriceTypeChange(true)} /> Whole Sale</label>
                  <label className="flex items-center gap-2 text-xs font-bold"><input type="radio" checked={formData.isRetail} onChange={() => handlePriceTypeChange(false)} /> Retail</label>
                  <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={formData.isOnCredit} onChange={e => setFormData({...formData, isOnCredit: e.target.checked})} /> On Credit Bill</label>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2"><label className="text-[10px] font-black w-20">Start KMs</label><input type="number" value={formData.startKms} onChange={e => { const start = Math.max(0, Number(e.target.value) || 0); setFormData({...formData, startKms: start, endKms: start + formData.rangeKms}); }} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs" /></div>
                    <div className="flex items-center gap-2"><label className="text-[10px] font-black w-20">End KMs</label><input type="number" value={formData.endKms} onChange={e => { const end = Math.max(0, Number(e.target.value) || 0); setFormData({...formData, endKms: end, rangeKms: Math.max(0, end - formData.startKms)}); }} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs" /></div>
                  </div>
                  <div className="flex flex-col justify-end">
                    <div className="text-[10px] font-black text-slate-400 mb-1">Income Account</div>
                    <div className="flex border border-[#cbd5e1] rounded overflow-hidden">
                      <input type="text" value="40001001" className="w-20 bg-slate-50 px-2 py-1 text-[10px] font-bold border-r" readOnly />
                      <select className="flex-1 bg-white px-2 py-1 text-[10px] font-bold outline-none"><option>Sales Return</option></select>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Panel */}
          <div className="col-span-12 lg:col-span-5 bg-[#fefce8] p-4 rounded border border-[#eab308] shadow-sm relative overflow-visible">
             <div className="absolute inset-0 overflow-hidden rounded pointer-events-none">
               <div className="absolute top-0 right-0 p-2 text-yellow-600 opacity-20"><User size={64}/></div>
             </div>
             <h3 className="text-xs font-black text-yellow-800 uppercase tracking-widest mb-4 border-b border-yellow-200 pb-2">Customer Panel</h3>
             <div className="space-y-3 relative z-10">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-bold w-16">Code</label>
                  <div className="flex-1 flex gap-1">
                    <input type="text" value={formData.customerCode} className="w-32 border border-[#eab308] rounded px-2 py-1 text-xs" readOnly />
                    <div className="flex-1 relative">
                       <input 
                         type="text" 
                         placeholder="Search Customer Name..." 
                         value={formData.customerName} 
                         onFocus={(e) => { e.target.select(); setShowCustomerSearch(true); }}
                         onChange={e => { 
                           setFormData({
                             ...formData, 
                             customerName: e.target.value,
                             customerId: "",
                             customerCode: "",
                             customerAddress: "",
                             customerTelephone: ""
                           }); 
                           setShowCustomerSearch(true); 
                         }} 
                         onKeyDown={handleCustomerKeyDown}
                         className="w-full border border-[#eab308] rounded px-2 py-1 text-xs outline-none font-bold" 
                       />
                       {showCustomerSearch && (
                         <>
                           <div className="fixed inset-0 z-40" onClick={() => setShowCustomerSearch(false)} />
                           <div ref={customerListRef} className="absolute top-full right-0 min-w-full w-72 sm:w-80 bg-white border border-slate-200 rounded-lg shadow-2xl z-50 max-h-64 overflow-y-auto mt-1">
                               {displayedCustomers.length === 0 ? (
                                 <div className="px-3 py-3 text-xs text-slate-500 italic font-bold">
                                   No customer found matching &quot;{formData.customerName}&quot;
                                 </div>
                               ) : displayedCustomers.map((c, idx) => (
                                 <div 
                                   key={c._id || idx} 
                                   className={`px-3 py-2 text-xs cursor-pointer font-bold border-b last:border-b-0 relative z-50 transition-colors ${
                                     idx === activeCustomerIndex ? 'bg-yellow-100 text-yellow-900' : 'hover:bg-yellow-50 text-slate-800'
                                   }`} 
                                   onClick={() => {
                                     setFormData({...formData, customerId: c._id, customerName: c.name || c.companyName, customerCode: c.code, customerAddress: c.address || "", customerTelephone: c.phone || "", customerBalance: c.balance || 0});
                                     setShowCustomerSearch(false);
                                   }}
                                 >
                                   <div className="truncate">{c.name || c.companyName}</div>
                                 </div>
                               ))}
                           </div>
                         </>
                       )}
                    </div>
                  </div>
                </div>
                <div className="flex gap-3"><label className="text-xs font-bold w-16">Address</label><textarea value={formData.customerAddress} readOnly className="flex-1 border border-[#eab308] rounded px-2 py-1 text-xs h-16 resize-none bg-yellow-50/50 outline-none" /></div>
                <div className="flex items-center gap-3"><label className="text-xs font-bold w-16">Telephone</label><input type="text" value={formData.customerTelephone} readOnly className="flex-1 border border-[#eab308] rounded px-2 py-1 text-xs bg-yellow-50/50 outline-none" /></div>
                <div className="flex items-center gap-3 bg-yellow-100 p-2 rounded">
                  <label className="text-xs font-black text-yellow-900 w-16 uppercase">Refund Bal</label>
                  <div className="flex-1 text-right text-lg font-black text-rose-600 font-mono">
                    {displayBalance}
                  </div>
                </div>
                {/* Previous Invoices Button */}
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPrevInvoicesModal(true)}
                    className="px-3 py-1.5 bg-yellow-600 hover:bg-yellow-700 text-white text-[10px] font-black uppercase tracking-wider rounded transition-all shadow-sm"
                  >
                    Previous Invoices
                  </button>
                </div>
             </div>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 lg:col-span-9 bg-white border border-[#cbd5e1] rounded shadow-sm flex flex-col min-h-[300px] overflow-hidden">
             <div className="flex-1 overflow-auto">
                <table className="w-full text-left border-collapse min-w-[1000px]">
                  <thead className="sticky top-0 bg-[#f8fafc] z-20 border-b border-[#cbd5e1]">
                    <tr>
                      <th className="px-3 py-2 text-[10px] font-black text-slate-500 uppercase border-r w-32">Item Code</th>
                      <th className="px-3 py-2 text-[10px] font-black text-slate-500 uppercase border-r min-w-[200px]">Description</th>
                      <th className="px-3 py-2 text-[10px] font-black text-slate-500 uppercase border-r w-24 text-right">Purchase Price</th>
                      <th className="px-2 py-2 text-[10px] font-black text-slate-500 uppercase border-r w-20 text-center">Ctns</th>
                      <th className="px-2 py-2 text-[10px] font-black text-slate-500 uppercase border-r w-20 text-center">Gals</th>
                      <th className="px-2 py-2 text-[10px] font-black text-slate-500 uppercase border-r w-20 text-center">Ltrs</th>
                      <th className="px-3 py-2 text-[10px] font-black text-slate-500 uppercase border-r w-24 text-right">Rate Ctn</th>
                      <th className="px-3 py-2 text-[10px] font-black text-slate-500 uppercase border-r w-28 text-right">Gross Amt</th>
                      <th className="px-3 py-2 text-[10px] font-black text-slate-500 uppercase border-r min-w-[150px]">Reason</th>
                      <th className="px-3 py-2 text-[10px] font-black text-slate-500 uppercase w-28 text-right">Net Amount</th>
                      <th className="w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {items.map((line) => {
                      return (
                      <tr key={line.id} className={`group ${selectedLineId === line.id ? 'bg-blue-50' : 'hover:bg-slate-50'}`} onClick={() => setSelectedLineId(line.id)}>
                        <td className="p-0 border-r relative">
                          <ItemSearchInput
                            value={line.itemCode || ""}
                            availableItems={availableItems}
                            onSelect={(selected) => {
                              updateItem(line.id, "itemId", selected._id);
                            }}
                            onChange={(val) => updateItem(line.id, "itemCode", val)}
                            onActiveItemChange={(activeItem) => {
                              setPreviewItemId(activeItem ? activeItem._id : null);
                            }}
                            placeholder="Search..."
                            className="px-3"
                          />
                        </td>
                        <td className="px-3 py-2 text-xs font-medium border-r">{line.description}</td>
                        <td className="px-3 py-2 text-xs font-black text-right border-r font-mono bg-slate-50">
                          {Math.round(availableItems.find(ai => ai._id === line.itemId)?.purchaseRate || 0).toLocaleString()}
                        </td>
                        <td className="p-0 border-r"><input type="number" value={line.cartons} onChange={e => updateItem(line.id, "cartons", parseFloat(e.target.value) || 0)} className="w-full px-2 py-2 text-xs font-black text-center outline-none bg-transparent" /></td>
                        <td className="p-0 border-r"><input type="number" value={line.gallons} onChange={e => updateItem(line.id, "gallons", parseFloat(e.target.value) || 0)} className="w-full px-2 py-2 text-xs font-black text-center outline-none bg-transparent" /></td>
                        <td className="p-0 border-r"><input type="number" value={line.liters} onChange={e => updateItem(line.id, "liters", parseFloat(e.target.value) || 0)} className="w-full px-2 py-2 text-xs font-black text-center outline-none bg-transparent" /></td>
                        <td className="p-0 border-r"><input type="number" value={line.ratePerCtn} onChange={e => updateItem(line.id, "ratePerCtn", parseFloat(e.target.value) || 0)} className="w-full px-3 py-2 text-xs font-black text-right outline-none bg-transparent" /></td>
                        <td className="px-3 py-2 text-xs font-black text-right border-r font-mono">-{Math.round(line.grossAmount).toLocaleString()}</td>
                        <td className="p-0 border-r"><input type="text" value={line.reason} onChange={e => updateItem(line.id, "reason", e.target.value)} className="w-full px-3 py-2 text-xs font-bold outline-none bg-transparent" placeholder="Reason for return" /></td>
                        <td className="px-3 py-2 text-xs font-black text-right font-mono text-rose-600">-{Math.round(line.netAmount).toLocaleString()}</td>
                        <td className="p-1"><button onClick={() => removeItem(line.id)} className="p-1 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100"><Trash2 size={14}/></button></td>
                      </tr>
                      );
                    })}
                    <tr className="bg-slate-50"><td colSpan={10} className="p-2"><button onClick={addItem} className="flex items-center gap-1 text-[10px] font-black text-blue-600 uppercase"><PlusCircle size={14}/> Add New Row</button></td></tr>
                  </tbody>
                </table>
             </div>
          </div>

          <div className="col-span-12 lg:col-span-3 bg-[#f8fafc] border border-[#cbd5e1] rounded shadow-sm flex flex-col p-3 text-xs">
             {selectedItemDetails ? (
               <div className="space-y-2">
                 <div className="flex justify-between items-start">
                   <div className="flex gap-2">
                     <span className="text-slate-500">Selling Price PKR:</span>
                     <span className="font-bold text-black">
                       {formData.isWholesale ? 
                         (selectedItemDetails.wholesaleRate || 0).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2}) : 
                         (selectedItemDetails.retailRate || 0).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                     </span>
                   </div>
                    <div className="flex gap-2 text-rose-600 font-bold flex-col items-end">
                      <div className="flex gap-2">
                        <span>Cartons:</span>
                        <span>{Number(selectedItemDetails.stockQtyCartons || 0).toFixed(2)}</span>
                      </div>
                      {selectedItemDetails.gallonsInCtn || selectedItemDetails.litersInCtn ? (
                        <div className="text-[10px] text-slate-500 font-normal">
                          ({(Number(selectedItemDetails.stockQtyCartons || 0) * (selectedItemDetails.gallonsInCtn || 0)).toFixed(1)} G / 
                           {(Number(selectedItemDetails.stockQtyCartons || 0) * (selectedItemDetails.litersInCtn || 0)).toFixed(1)} L)
                        </div>
                      ) : null}
                    </div>
                 </div>
                 
                 <div className="flex gap-2">
                   <span className="text-slate-500 w-16">Category:</span>
                   <span className="font-bold truncate" title={selectedItemDetails.category || "N/A"}>{selectedItemDetails.category || "N/A"}</span>
                 </div>
                 
                 <div className="flex gap-2">
                   <span className="text-slate-500 w-16">Description:</span>
                   <span className="font-bold truncate" title={selectedItemDetails.name}>{selectedItemDetails.name}</span>
                 </div>

                 <div className="flex gap-2">
                   <span className="text-slate-500 w-16">History:</span>
                   <span className="font-bold truncate">{formData.customerName || "Walk-in (Cash) Customer"}</span>
                 </div>

                 <div className="mt-2 border border-[#cbd5e1] rounded bg-white overflow-hidden">
                   <table className="w-full text-left text-[9px]">
                     <thead className="bg-slate-100 border-b border-[#cbd5e1]">
                       <tr>
                         <th className="p-1 font-normal text-slate-600 border-r border-[#cbd5e1]">Inv. No.</th>
                         <th className="p-1 font-normal text-slate-600 border-r border-[#cbd5e1]">Date</th>
                         <th className="p-1 font-normal text-slate-600 border-r border-[#cbd5e1]">Customer</th>
                         <th className="p-1 font-normal text-slate-600 border-r border-[#cbd5e1]">Quantity</th>
                         <th className="p-1 font-normal text-slate-600 border-r border-[#cbd5e1]">Rate</th>
                         <th className="p-1 font-normal text-slate-600">Amount</th>
                       </tr>
                     </thead>
                     <tbody>
                        {itemHistory.length > 0 ? (
                          itemHistory.map((h, i) => (
                            <tr key={i} className="border-b border-[#cbd5e1] last:border-0">
                              <td className="p-1 border-r border-[#cbd5e1] truncate max-w-[40px]" title={h.invoiceNo}>{h.invoiceNo}</td>
                              <td className="p-1 border-r border-[#cbd5e1] truncate max-w-[40px]">{h.date}</td>
                              <td className="p-1 border-r border-[#cbd5e1] truncate max-w-[50px]" title={h.customer}>{h.customer}</td>
                              <td className="p-1 border-r border-[#cbd5e1] truncate max-w-[40px]">{h.quantity}</td>
                              <td className="p-1 border-r border-[#cbd5e1]">{h.rate}</td>
                              <td className="p-1">{h.amount}</td>
                            </tr>
                          ))
                        ) : (
                          <>
                            <tr>
                              <td className="p-1 border-r border-[#cbd5e1] border-b h-5"></td>
                              <td className="p-1 border-r border-[#cbd5e1] border-b"></td>
                              <td className="p-1 border-r border-[#cbd5e1] border-b"></td>
                              <td className="p-1 border-r border-[#cbd5e1] border-b"></td>
                              <td className="p-1 border-r border-[#cbd5e1] border-b"></td>
                              <td className="p-1 border-b border-[#cbd5e1]"></td>
                            </tr>
                            <tr>
                              <td className="p-1 border-r border-[#cbd5e1] border-b h-5"></td>
                              <td className="p-1 border-r border-[#cbd5e1] border-b"></td>
                              <td className="p-1 border-r border-[#cbd5e1] border-b"></td>
                              <td className="p-1 border-r border-[#cbd5e1] border-b"></td>
                              <td className="p-1 border-r border-[#cbd5e1] border-b"></td>
                              <td className="p-1 border-b border-[#cbd5e1]"></td>
                            </tr>
                          </>
                        )}
                     </tbody>
                   </table>
                 </div>
               </div>
             ) : (
               <div className="flex-1 flex items-center justify-center text-slate-400 italic">No item selected</div>
             )}
          </div>
        </div>

        <div className="grid grid-cols-12 gap-4 pb-8">
           <div className="col-span-12 lg:col-span-7 bg-white p-4 rounded border border-[#cbd5e1] shadow-sm space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                   <div className="flex items-center gap-2"><label className="text-xs font-bold w-24">Location</label><select value={formData.locationId} onChange={e => setFormData({...formData, locationId: e.target.value})} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs">{locations.map(l => (<option key={l._id} value={l._id}>{l.name}</option>))}</select></div>
                   <div className="flex items-center gap-2"><label className="text-xs font-bold w-24">Job No</label><input type="text" value={formData.jobNo} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs" /></div>
                </div>
                <div className="space-y-2">
                   <div className="flex gap-2 col-span-2"><label className="text-xs font-bold w-24 pt-1">Remarks</label><textarea value={formData.remarks} onChange={e => setFormData({...formData, remarks: e.target.value})} className="flex-1 border border-[#cbd5e1] rounded px-2 py-1 text-xs h-16 resize-none" /></div>
                </div>
              </div>
              <div className="bg-slate-50 p-2 rounded border border-slate-100"><div className="text-[10px] font-black text-slate-400 uppercase mb-1">Refund in Words</div><div className="text-xs font-black text-slate-700 italic">Rupees {netTotal.toLocaleString()} only.</div></div>
           </div>

           <div className="col-span-12 lg:col-span-5 bg-slate-800 text-white p-6 rounded border border-slate-900 shadow-xl space-y-4">
              <div className="space-y-3">
                 <div className="flex justify-between items-center border-b border-slate-700 pb-2"><span className="text-xs font-bold text-slate-400 uppercase">Gross Refund</span><span className="text-lg font-black font-mono">-{Math.round(grossTotal).toLocaleString()}</span></div>
                 <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase">Additional Discount</span><input type="number" value={formData.additionalDiscount} onChange={e => setFormData({...formData, additionalDiscount: Math.max(0, Number(e.target.value) || 0)})} className="w-32 bg-slate-700 border border-slate-600 rounded px-2 py-1 text-right font-black font-mono text-rose-400 outline-none" /></div>
                 <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase">Car Service</span><input type="number" value={formData.carService} onChange={e => setFormData({...formData, carService: Math.max(0, Number(e.target.value) || 0)})} className="w-32 bg-slate-700 border border-slate-600 rounded px-2 py-1 text-right font-black font-mono text-blue-300 outline-none" /></div>
                 <div className="flex justify-between items-center"><span className="text-xs font-bold text-slate-400 uppercase">Car Wash Discount</span><input type="number" value={formData.carServiceDiscount} onChange={e => setFormData({...formData, carServiceDiscount: Math.max(0, Number(e.target.value) || 0)})} className="w-32 bg-slate-700 border border-slate-600 rounded px-2 py-1 text-right font-black font-mono text-rose-300 outline-none" /></div>
                 <div className="flex justify-between items-center bg-slate-700/50 p-3 rounded-lg border border-slate-600 mt-4"><span className="text-sm font-black text-white uppercase tracking-wider">Net Refund</span><span className="text-3xl font-black font-mono text-rose-400">-{Math.round(netTotal).toLocaleString()}</span></div>
                 <div className="flex justify-between items-center pt-4"><span className="text-xs font-bold text-slate-400 uppercase">Amount Refunded</span><input type="number" value={formData.amountReceived} onChange={e => setFormData({...formData, amountReceived: Number(e.target.value)})} className="w-40 bg-white text-slate-900 border-none rounded px-3 py-2 text-right text-lg font-black font-mono outline-none" /></div>
                 <div className="flex justify-between items-center pt-2"><span className="text-xs font-bold text-slate-400 uppercase">Balance</span><span className={`text-xl font-black font-mono ${balanceAmount > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>-{Math.round(balanceAmount).toLocaleString()}</span></div>
              </div>
           </div>
        </div>
      </div>
      {printData && (
        <PrintTemplate 
          formatName="Sale Return" 
          defaultFormat="thermal"
          data={printData}
          items={printData.lines}
          autoPrint={true}
          onPrintComplete={() => {
            setPrintData(null);
            onClose();
          }}
        />
      )}
      {showCustomerModal && (
        <CustomerModal 
          isOpen={showCustomerModal} 
          onClose={() => setShowCustomerModal(false)} 
          onSave={handleSaveCustomer}
        />
      )}

      {showPrevInvoicesModal && (
        <ERPModal
          isOpen={showPrevInvoicesModal}
          onClose={() => {
            setShowPrevInvoicesModal(false);
            setSelectedPrevInvoice(null);
          }}
          title={`Previous Returns - ${formData.customerName}`}
          size="2xl"
        >
          <div className="space-y-6">
            {/* Search and Filters */}
            <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-lg border">
              <Search size={16} className="text-slate-400" />
              <input
                type="text"
                placeholder="Search by Return Invoice No..."
                value={prevInvoiceSearchQuery}
                onChange={(e) => setPrevInvoiceSearchQuery(e.target.value)}
                className="bg-transparent text-xs outline-none flex-1 font-bold"
              />
            </div>

            {/* Invoices Table */}
            <div className="border rounded-lg overflow-hidden bg-white max-h-[300px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b font-black text-slate-500 uppercase tracking-wider sticky top-0">
                  <tr>
                    <th className="px-4 py-2">Return No</th>
                    <th className="px-4 py-2">Date</th>
                    <th className="px-4 py-2 text-right">Net Amount</th>
                    <th className="px-4 py-2 text-right">Refunded</th>
                    <th className="px-4 py-2 text-right">Remaining</th>
                    <th className="px-4 py-2 text-center">Status</th>
                    <th className="px-4 py-2 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y font-bold text-slate-700">
                  {isLoadingPrevInvoices ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400 italic">Loading returns...</td>
                    </tr>
                  ) : prevInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400 italic">No previous returns found</td>
                    </tr>
                  ) : (
                    prevInvoices
                      .filter((inv) =>
                        inv.invoiceNo.toLowerCase().includes(prevInvoiceSearchQuery.toLowerCase())
                      )
                      .map((inv) => {
                        const remaining = (inv.totalAmount || 0) - (inv.amountReceived || 0);
                        let paymentStatus = "Unpaid";
                        if (remaining <= 0) paymentStatus = "Paid";
                        else if (inv.amountReceived > 0) paymentStatus = "Partially Paid";

                        const isSelected = selectedPrevInvoice?._id === inv._id;

                        return (
                          <tr
                            key={inv._id}
                            className={`hover:bg-slate-50 cursor-pointer transition-colors ${
                              isSelected ? "bg-blue-50/50" : ""
                            }`}
                            onClick={() => setSelectedPrevInvoice(inv)}
                          >
                            <td className="px-4 py-2 text-blue-600 font-black">{inv.invoiceNo}</td>
                            <td className="px-4 py-2">{new Date(inv.date).toLocaleDateString()}</td>
                            <td className="px-4 py-2 text-right">{(inv.totalAmount || 0).toFixed(2)}</td>
                            <td className="px-4 py-2 text-right">{(inv.amountReceived || 0).toFixed(2)}</td>
                            <td className="px-4 py-2 text-right text-rose-600">{Math.max(0, remaining).toFixed(2)}</td>
                            <td className="px-4 py-2 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[9px] uppercase tracking-wider font-black ${
                                paymentStatus === "Paid" ? "bg-emerald-100 text-emerald-700" :
                                paymentStatus === "Partially Paid" ? "bg-yellow-100 text-yellow-700" :
                                "bg-rose-100 text-rose-700"
                              }`}>
                                {paymentStatus}
                              </span>
                            </td>
                            <td className="px-4 py-2 text-center flex items-center justify-center gap-2" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleEditInvoiceFromModal(inv)}
                                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[9px] uppercase tracking-wider rounded font-black border"
                              >
                                Edit
                              </button>
                              {remaining > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedPrevInvoice(inv);
                                    setPayAmount(remaining.toFixed(2));
                                    setPayDate(new Date().toISOString().split("T")[0]);
                                    setShowReceivePaymentDialog(true);
                                  }}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[9px] uppercase tracking-wider rounded font-black shadow-sm"
                                >
                                  Pay
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                  )}
                </tbody>
              </table>
            </div>

            {/* Selected Invoice Details and History */}
            {selectedPrevInvoice && (
              <div className="bg-slate-50 p-4 rounded-xl border space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
                <div className="flex justify-between border-b pb-2">
                  <h4 className="text-xs font-black text-slate-500 uppercase tracking-widest">
                    Return Items: {selectedPrevInvoice.invoiceNo}
                  </h4>
                  <span className="text-xs font-bold text-slate-700">
                    Outstanding: Rs. {((selectedPrevInvoice.totalAmount || 0) - (selectedPrevInvoice.amountReceived || 0)).toFixed(2)}
                  </span>
                </div>

                {/* Items Mini-list */}
                <div className="text-[10px] space-y-1">
                  {selectedPrevInvoice.lines?.map((line: any, idx: number) => (
                    <div key={idx} className="flex justify-between font-bold text-slate-600">
                      <span>{line.itemId?.name || line.description} (x{line.cartons} ctn)</span>
                      <span>Rs. {(line.netAmount || 0).toFixed(2)}</span>
                    </div>
                  ))}
                </div>

                {/* Payment History Section */}
                <div className="pt-2">
                  <h4 className="text-xs font-black text-slate-500 uppercase tracking-widest border-b pb-2 mb-2">
                    Refund History
                  </h4>
                  {isLoadingHistory ? (
                    <p className="text-[10px] text-slate-400 italic">Loading refund history...</p>
                  ) : prevInvoiceHistory.length === 0 ? (
                    <p className="text-[10px] text-slate-400 italic">No refund payments recorded for this return yet.</p>
                  ) : (
                    <div className="border rounded overflow-hidden bg-white max-h-[150px] overflow-y-auto">
                      <table className="w-full text-left text-[10px]">
                        <thead className="bg-slate-100 border-b font-black text-slate-500 uppercase tracking-wider sticky top-0">
                          <tr>
                            <th className="px-3 py-1.5">Date</th>
                            <th className="px-3 py-1.5">Voucher No</th>
                            <th className="px-3 py-1.5 text-right">Amount Refunded</th>
                            <th className="px-3 py-1.5">Method</th>
                            <th className="px-3 py-1.5">User</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y font-bold text-slate-600">
                          {prevInvoiceHistory.map((hist, idx) => (
                            <tr key={idx} className="hover:bg-slate-50">
                              <td className="px-3 py-1.5">{new Date(hist.date).toLocaleDateString()}</td>
                              <td className="px-3 py-1.5 font-mono text-slate-900">{hist.voucherNo}</td>
                              <td className="px-3 py-1.5 text-right font-black">{(hist.amountReceived || 0).toFixed(2)}</td>
                              <td className="px-3 py-1.5">
                                <span className={`px-1.5 py-0.5 rounded text-[8px] uppercase tracking-wider font-black ${
                                  hist.paymentMethod === "Cash" ? "bg-yellow-100 text-yellow-700" : "bg-blue-100 text-blue-700"
                                }`}>
                                  {hist.paymentMethod}
                                </span>
                              </td>
                              <td className="px-3 py-1.5 text-slate-500">{hist.user}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </ERPModal>
      )}

      {/* Receive Remaining Payment Dialog */}
      {showReceivePaymentDialog && selectedPrevInvoice && (
        <ERPModal
          isOpen={showReceivePaymentDialog}
          onClose={() => setShowReceivePaymentDialog(false)}
          title={`Pay Outstanding Refund - ${selectedPrevInvoice.invoiceNo}`}
          size="md"
        >
          <div className="space-y-4 text-xs">
            <div className="bg-slate-50 p-3 rounded-lg border flex justify-between items-center font-bold">
              <span className="text-slate-500">Outstanding Balance:</span>
              <span className="text-rose-600 font-black text-sm">
                Rs. {((selectedPrevInvoice.totalAmount || 0) - (selectedPrevInvoice.amountReceived || 0)).toFixed(2)}
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Amount to Pay *</label>
              <input
                type="number"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-black focus:bg-white outline-none focus:border-emerald-600 transition-all text-right font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Payment Method *</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as "Cash" | "Bank")}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-bold focus:bg-white outline-none"
              >
                <option value="Cash">Cash</option>
                <option value="Bank">Bank</option>
              </select>
            </div>

            {payMethod === "Bank" && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Select Bank Account *</label>
                <select
                  value={payBankId}
                  onChange={(e) => setPayBankId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-bold focus:bg-white outline-none"
                >
                  <option value="">-- Select Bank Account --</option>
                  {banks.map((b: any) => (
                    <option key={b._id} value={b._id}>{b.name} ({b.accountNumber})</option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Payment Date *</label>
              <input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-bold focus:bg-white outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Remarks</label>
              <textarea
                rows={2}
                value={payRemarks}
                onChange={(e) => setPayRemarks(e.target.value)}
                placeholder="Payment description..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-bold focus:bg-white outline-none resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReceivePaymentDialog(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePostPayment}
                disabled={isPostingPayment}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold shadow-lg shadow-emerald-600/10 disabled:opacity-50"
              >
                {isPostingPayment ? "Posting..." : "Post Payment"}
              </button>
            </div>
          </div>
        </ERPModal>
      )}
    </div>
  );
}
