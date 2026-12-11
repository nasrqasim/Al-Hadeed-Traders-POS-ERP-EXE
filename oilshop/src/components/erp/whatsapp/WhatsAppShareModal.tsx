"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import {
  X,
  Send,
  Phone,
  MessageCircle,
  FileText,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  Download,
  Printer,
  Copy,
  Camera,
  ExternalLink,
} from "lucide-react";
import { renderSlipToPngBlob } from "@/lib/slipCanvasRenderer";

interface WhatsAppShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  party: any;
  type?: "Statement" | "Invoice" | "Receipt" | "Reminder";
  referenceId?: string;
  documentData?: any;
  shopProfile?: any;
  initialMode?: "image" | "text";
}

const numEmojis = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];

// Module-level 5-minute TTL catalog cache so repeated modal opens never re-query Firebase
let catalogCache: { items: any[]; categories: any[]; fetchedAt: number } | null = null;
let catalogInFlight: Promise<{ items: any[]; categories: any[] }> | null = null;
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

async function getCachedCatalogs(): Promise<{ items: any[]; categories: any[] }> {
  const now = Date.now();
  if (catalogCache && now - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return { items: catalogCache.items, categories: catalogCache.categories };
  }
  if (catalogInFlight) return catalogInFlight;

  catalogInFlight = Promise.all([
    fetch("/api/items?limit=1000").then((r) => r.json()).catch(() => ({})),
    fetch("/api/categories").then((r) => r.json()).catch(() => ({})),
  ])
    .then(([itemsRes, catsRes]) => {
      const items = itemsRes?.ok && Array.isArray(itemsRes.data)
        ? itemsRes.data
        : Array.isArray(itemsRes?.data?.items)
        ? itemsRes.data.items
        : [];
      const categories = catsRes?.ok && Array.isArray(catsRes.data) ? catsRes.data : [];
      catalogCache = { items, categories, fetchedAt: Date.now() };
      return { items, categories };
    })
    .finally(() => {
      catalogInFlight = null;
    });

  return catalogInFlight;
}

export function formatWhatsAppPhone(raw: string): { valid: boolean; clean: string; error?: string } {
  const digits = String(raw || "").replace(/[^0-9]/g, "");
  if (!digits || digits.length < 10) {
    return { valid: false, clean: "", error: "Please enter a valid WhatsApp number (at least 10 digits)." };
  }
  let clean = digits;
  if (clean.startsWith("00")) {
    clean = clean.slice(2);
  }
  if (clean.startsWith("0")) {
    clean = "92" + clean.substring(1);
  } else if (clean.length === 10 && clean.startsWith("3")) {
    clean = "92" + clean;
  }
  if (clean.length < 11 || clean.length > 15) {
    return { valid: false, clean: "", error: "Invalid phone number length for WhatsApp." };
  }
  return { valid: true, clean };
}

export function buildWhatsAppMessage({
  shopName,
  type,
  party,
  documentData,
  shopProfile,
  itemsCatalog = [],
  categoriesCatalog = [],
}: {
  shopName: string;
  type: string;
  party: any;
  documentData: any;
  shopProfile?: any;
  itemsCatalog?: any[];
  categoriesCatalog?: any[];
}) {
  const isVendor =
    party?.type === "Vendor" ||
    Boolean(documentData?.vendorName) ||
    Boolean(documentData?.type && String(documentData.type).toLowerCase().includes("purchase"));

  const partyLabel = isVendor ? "Vendor" : "Customer";
  const partyName =
    party?.name ||
    party?.companyName ||
    documentData?.customerName ||
    documentData?.vendorName ||
    (isVendor ? "Valued Vendor" : "Valued Customer");

  const rawDate = documentData?.date ? new Date(documentData.date) : new Date();
  const validDate = isNaN(rawDate.getTime()) ? new Date() : rawDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dayStr = String(validDate.getDate()).padStart(2, "0");
  const monthStr = months[validDate.getMonth()];
  const yearStr = validDate.getFullYear();
  let hours = validDate.getHours();
  const minutes = String(validDate.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const timeFormatted = `${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
  const dateTimeStr = `${dayStr}-${monthStr}-${yearStr} | ${timeFormatted}`;

  const docNo =
    documentData?.invoiceNo ||
    documentData?.dcNo ||
    documentData?.receiptNumber ||
    documentData?.voucherNo ||
    "1048";
  const docNoClean = String(docNo).startsWith("#") ? docNo : `#${docNo}`;

  const agencyName = (shopProfile?.companyName || shopName || "AL HADEED TRADERS").toUpperCase();
  const agencyCity = shopProfile?.address ? shopProfile.address.split(",")[0].trim() : "Winder";
  const rawAgencyPhone = String(shopProfile?.phone || "").trim();
  const cleanAgencyDigits = rawAgencyPhone.replace(/[^0-9]/g, "");
  const agencyPhone =
    rawAgencyPhone && !["03158060240", "03152914836", "03108444612"].includes(cleanAgencyDigits)
      ? rawAgencyPhone
      : "03335411558";

  const partyLocation = party?.address || party?.city || documentData?.location || documentData?.customerAddress || "";

  // Account Statement format
  if (
    type === "Statement" &&
    (documentData?.closing !== undefined || documentData?.totalDr !== undefined || documentData?.totalCr !== undefined)
  ) {
    const lines: string[] = [];
    lines.push(`🛢️ ${agencyName}`);
    lines.push(`📍 ${agencyCity} | 📞 ${agencyPhone}`);
    lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);
    lines.push(`* Statement: ${partyName}`);
    lines.push(`* Date & Time: ${dateTimeStr}`);
    lines.push(`* ${partyLabel}: ${partyName}`);
    if (partyLocation) lines.push(`* Location: ${partyLocation}`);
    lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);
    lines.push(`📋 ACCOUNT SUMMARY:`);
    lines.push(`* Opening Balance: Rs. ${Math.round(documentData.opening || 0).toLocaleString()}`);
    lines.push(`* Total ${isVendor ? "Payments (Debits)" : "Sales (Debits)"}: Rs. ${Math.round(documentData.totalDr || 0).toLocaleString()}`);
    lines.push(`* Total ${isVendor ? "Purchases (Credits)" : "Receipts (Credits)"}: Rs. ${Math.round(documentData.totalCr || 0).toLocaleString()}`);
    lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);
    const closingVal = Number(documentData.closing || 0);
    const balType = isVendor
      ? closingVal >= 0
        ? "Credit (Payable)"
        : "Debit (Advance)"
      : closingVal >= 0
      ? "Debit (Receivable)"
      : "Credit (Advance)";
    lines.push(`💰 NET CLOSING BALANCE: Rs. ${Math.round(Math.abs(closingVal)).toLocaleString()} ${balType}`);
    lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);
    lines.push(`✨ Thank you for visiting ${agencyName}!`);
    return lines.join("\n");
  }

  // Invoice / Bill format
  const lines: string[] = [];
  lines.push(`🛢️ ${agencyName}`);
  lines.push(`📍 ${agencyCity} | 📞 ${agencyPhone}`);
  lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);
  lines.push(`* ${isVendor ? "Bill" : "Invoice"}: ${docNoClean}`);
  lines.push(`* Date & Time: ${dateTimeStr}`);
  lines.push(`* ${partyLabel}: ${partyName}`);
  if (partyLocation) lines.push(`* Location: ${partyLocation}`);
  lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);

  const rawItems =
    documentData?.lines ||
    documentData?.items ||
    (type !== "Statement" ? documentData?.rows : []) ||
    [];

  if (rawItems.length > 0) {
    lines.push(`📦 ITEMS DETAILS:`);
    rawItems.forEach((item: any, idx: number) => {
      const emoji = numEmojis[idx] || `${idx + 1}️⃣`;
      const rawItemId = String(item.itemId?._id || item.itemId || "");
      const master = itemsCatalog.find(
        (i) =>
          String(i._id) === rawItemId ||
          String(i.code) === rawItemId ||
          i.name === item.description ||
          i.name === item.itemName
      );

      let name =
        item.description ||
        item.itemName ||
        item.name ||
        item.itemId?.name ||
        master?.name ||
        `Item ${idx + 1}`;
      if (name.startsWith("(") && name.includes(" - ")) {
        name = name.slice(1).split(" - ")[0].trim();
      }

      let cat = item.category || item.categoryName || item.itemId?.category || "";
      if (!cat && master?.mainCategoryId) {
        const catObj = categoriesCatalog.find((c) => String(c._id) === String(master.mainCategoryId));
        if (catObj?.name) cat = catObj.name;
      }
      if (!cat) {
        const lowerName = name.toLowerCase();
        if (
          lowerName.includes("20w") ||
          lowerName.includes("oil") ||
          lowerName.includes("sheel") ||
          lowerName.includes("atlas") ||
          lowerName.includes("zic") ||
          lowerName.includes("havoline") ||
          lowerName.includes("total")
        ) {
          cat = "Engine Oil";
        } else if (lowerName.includes("diesel") && lowerName.includes("filter")) {
          cat = "Diesel Filter";
        } else if (lowerName.includes("filter")) {
          cat = "Oil Filter";
        } else if (lowerName.includes("cloth") || lowerName.includes("کپڑا")) {
          cat = "Cleaning Cloth";
        }
      }

      let headerText = name;
      if (cat && !name.toLowerCase().includes(cat.toLowerCase())) {
        headerText = `${name} (${cat})`;
      }

      const unit = String(item.unit || item.itemId?.unit || master?.unit || "").toLowerCase();
      let qtyStr = "";

      if (unit.includes("piece") || unit.includes("pc") || cat.toLowerCase().includes("filter")) {
        const q = Number(item.qty || item.quantity || 1);
        qtyStr = `${q} Pc${q > 1 ? "s" : ""}`;
      } else if (unit.includes("kg")) {
        const q = Number(item.qty || item.quantity || 1);
        qtyStr = `${q} KG`;
      } else if (unit.includes("carton") || unit.includes("ctn")) {
        const q = Number(item.cartons || item.qty || item.quantity || 1);
        qtyStr = `${q} ${q === 1 ? "Carton" : "Cartons"}`;
      } else if (unit.includes("liter") || cat.toLowerCase().includes("oil")) {
        if (Number(item.cartons) > 0 && !item.liters) {
          const ctn = Number(item.cartons);
          qtyStr = `${ctn} ${ctn === 1 ? "Carton" : "Cartons"}`;
        } else if (Number(item.cartons) > 0 && Number(item.cartons) < 1) {
          qtyStr = `${item.cartons} Cartons`;
        } else if (Number(item.cartons) > 0) {
          const ctn = Number(item.cartons);
          qtyStr = `${ctn} ${ctn === 1 ? "Carton" : "Cartons"}`;
        } else if (Number(item.liters) > 0) {
          const l = Number(item.liters);
          qtyStr = `${l} ${l === 1 ? "Liter" : "Liters"}`;
        } else {
          const q = Number(item.qty || item.quantity || 1);
          qtyStr = `${q} Liters`;
        }
      } else {
        if (Number(item.cartons) > 0 && !item.liters) {
          const ctn = Number(item.cartons);
          qtyStr = `${ctn} ${ctn === 1 ? "Carton" : "Cartons"}`;
        } else if (Number(item.liters) > 0) {
          const l = Number(item.liters);
          qtyStr = `${l} ${l === 1 ? "Liter" : "Liters"}`;
        } else {
          const q = Number(item.qty || item.quantity || 1);
          qtyStr = `${q} ${item.unit || "Pc"}`;
        }
      }

      let rate = Number(item.rate || item.ratePerCarton || item.unitPrice || item.price || 0);
      let amt = Number(item.netAmount || item.total || item.grossAmount - (item.discount || 0) || 0);
      const unitsCount = Number(item.cartons) || Number(item.qty) || 1;
      if (amt === 0 && rate > 0) amt = rate * unitsCount;
      if (rate === 0 && amt > 0) rate = Math.round(amt / unitsCount);

      lines.push(`${emoji} ${headerText}`);
      lines.push(`* Qty: ${qtyStr} @ Rs. ${Math.round(rate).toLocaleString()} = Rs. ${Math.round(amt).toLocaleString()}`);
    });
    lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);
  }

  const grandTotal = Number(
    documentData?.totalAmount || documentData?.total || documentData?.grandTotal || documentData?.amount || 0
  );
  const paid = Number(documentData?.amountReceived || documentData?.amountPaid || 0);
  const isWalkInCust = partyName.toLowerCase().includes("walk-in") || partyName.toLowerCase().includes("walking");
  const effectivePaid = isWalkInCust && paid === 0 ? grandTotal : paid;
  const thisDue = Math.max(0, grandTotal - effectivePaid);

  let prevBal = 0;
  if (!isWalkInCust) {
    if (documentData?.previousBalance !== undefined && documentData?.previousBalance !== null) {
      prevBal = Math.max(0, Number(documentData.previousBalance) || 0);
    } else if (party?.balance !== undefined && party?.balance !== null) {
      prevBal = Math.max(0, Number(party.balance) - thisDue);
    }
  }

  const totalBal = prevBal + thisDue;

  if (rawItems.length > 0) {
    lines.push(`* Total Items: ${rawItems.length}`);
  }
  lines.push(`* Current Bill: Rs. ${Math.round(grandTotal).toLocaleString()}`);
  if (effectivePaid > 0) {
    lines.push(`* Amount Paid: Rs. ${Math.round(effectivePaid).toLocaleString()}`);
  }
  lines.push(`* Previous Balance: Rs. ${Math.round(prevBal).toLocaleString()}`);
  lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);
  lines.push(
    `💰 NET TOTAL PAYABLE: Rs. ${Math.round(totalBal).toLocaleString()}${
      totalBal === 0 && effectivePaid >= grandTotal ? " (PAID)" : ""
    }`
  );
  lines.push(`━━━━━━━━━━━━━━━━━━━━━━━`);
  lines.push(`✨ Thank you for visiting ${agencyName}! 📞 ${agencyPhone}`);

  return lines.join("\n");
}

export default function WhatsAppShareModal({
  isOpen,
  onClose,
  party,
  type = "Statement",
  referenceId,
  documentData,
  shopProfile,
  initialMode = "image",
}: WhatsAppShareModalProps) {
  const [activeMode, setActiveMode] = useState<"image" | "text">(initialMode);
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [infoNotice, setInfoNotice] = useState("");
  const [fallbackWaUrl, setFallbackWaUrl] = useState<string | null>(null);
  const [copySuccess, setCopySuccess] = useState(false);
  const [imageCopied, setImageCopied] = useState(false);
  const [itemsCatalog, setItemsCatalog] = useState<any[]>([]);
  const [categoriesCatalog, setCategoriesCatalog] = useState<any[]>([]);

  const cachedBlobRef = useRef<{ key: string; blob: Blob; url: string } | null>(null);
  const isSendingRef = useRef(false);
  const isGeneratingRef = useRef(false);

  const revokePreviewCache = useCallback(() => {
    if (cachedBlobRef.current?.url) {
      try {
        URL.revokeObjectURL(cachedBlobRef.current.url);
      } catch {}
    }
    cachedBlobRef.current = null;
    setPreviewImg(null);
  }, []);

  // Cleanup object URLs on unmount or close
  useEffect(() => {
    if (!isOpen) {
      revokePreviewCache();
      isSendingRef.current = false;
      isGeneratingRef.current = false;
    }
    return () => {
      if (cachedBlobRef.current?.url) {
        try {
          URL.revokeObjectURL(cachedBlobRef.current.url);
        } catch {}
        cachedBlobRef.current = null;
      }
    };
  }, [isOpen, revokePreviewCache]);

  useEffect(() => {
    if (isOpen) {
      setActiveMode(initialMode);
    }
  }, [isOpen, initialMode]);

  // Derived party / financial metrics (pure synchronous computation, zero side-effects)
  const isVendor = party?.type === "Vendor" || Boolean(documentData?.vendorName);
  const customerName =
    party?.name ||
    party?.companyName ||
    party?.vendor ||
    documentData?.customerName ||
    documentData?.vendorName ||
    (isVendor ? "Valued Vendor" : "Valued Customer");
  const customerPhone =
    party?.phone || party?.mobile || documentData?.customerPhone || documentData?.vendorPhone || "-";
  const customerAddress = party?.address || party?.city || documentData?.customerAddress || "-";
  const shopName = shopProfile?.companyName || "AL HADEED TRADERS";
  const rawAgencyPhone = String(shopProfile?.phone || "").trim();
  const cleanAgencyDigits = rawAgencyPhone.replace(/[^0-9]/g, "");
  const agencyPhone =
    rawAgencyPhone && !["03158060240", "03152914836", "03108444612"].includes(cleanAgencyDigits)
      ? rawAgencyPhone
      : "03335411558";

  const rawItems = useMemo(
    () =>
      documentData?.lines ||
      documentData?.items ||
      (type !== "Statement" ? documentData?.rows : []) ||
      [],
    [documentData, type]
  );

  const grandTotal = Number(
    documentData?.totalAmount || documentData?.total || documentData?.grandTotal || documentData?.amount || 0
  );
  const paid = Number(documentData?.amountReceived || documentData?.amountPaid || 0);
  const isWalkInCust =
    customerName.toLowerCase().includes("walk-in") || customerName.toLowerCase().includes("walking");
  const effectivePaid = isWalkInCust && paid === 0 ? grandTotal : paid;
  const thisDue = Math.max(0, grandTotal - effectivePaid);

  let prevBal = 0;
  if (!isWalkInCust) {
    if (documentData?.previousBalance !== undefined && documentData?.previousBalance !== null) {
      prevBal = Math.max(0, Number(documentData.previousBalance) || 0);
    } else if (party?.balance !== undefined && party?.balance !== null) {
      prevBal = Math.max(0, Number(party.balance) - thisDue);
    }
  }
  const totalBal = prevBal + thisDue;

  const isStatement = type === "Statement";
  const docNo = String(
    documentData?.invoiceNo || documentData?.voucherNo || documentData?.receiptNumber || referenceId || "-"
  );

  const slipCacheKey = useMemo(() => {
    const rowLen = isStatement ? (documentData?.rows?.length || 0) : rawItems.length;
    return `${type}|${docNo}|${customerName}|${grandTotal}|${effectivePaid}|${prevBal}|${rowLen}|${
      documentData?.closing ?? ""
    }`;
  }, [type, docNo, customerName, grandTotal, effectivePaid, prevBal, isStatement, documentData?.rows?.length, documentData?.closing, rawItems.length]);

  // Lazy cached catalog load ONLY if line items need category enrichment
  useEffect(() => {
    if (!isOpen || isStatement || rawItems.length === 0) return;
    const needsEnrich = rawItems.some((item: any) => !item.category && !item.categoryName);
    if (!needsEnrich) return;

    let cancelled = false;
    getCachedCatalogs().then(({ items, categories }) => {
      if (!cancelled) {
        setItemsCatalog(items);
        setCategoriesCatalog(categories);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isStatement, rawItems]);

  // Initialize phone and message cleanly when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const initialPhone =
      party?.phone ||
      party?.mobile ||
      documentData?.customerPhone ||
      documentData?.vendorPhone ||
      documentData?.phone ||
      "";
    setPhone(initialPhone);
    setStatus("idle");
    setErrorMessage("");
    setInfoNotice("");
    setFallbackWaUrl(null);
    setCopySuccess(false);
    setImageCopied(false);
  }, [isOpen, party, documentData]);

  // Keep message text synchronized without resetting cached image
  useEffect(() => {
    if (!isOpen) return;
    const generated = buildWhatsAppMessage({
      shopName,
      type,
      party,
      documentData,
      shopProfile,
      itemsCatalog,
      categoriesCatalog,
    });
    setMessage(generated);
  }, [isOpen, shopName, type, party, documentData, shopProfile, itemsCatalog, categoriesCatalog]);

  const generateOrGetCachedSlip = useCallback(
    async (forceRefresh = false): Promise<{ blob: Blob; url: string }> => {
      if (!forceRefresh && cachedBlobRef.current && cachedBlobRef.current.key === slipCacheKey) {
        return { blob: cachedBlobRef.current.blob, url: cachedBlobRef.current.url };
      }
      if (isGeneratingRef.current && cachedBlobRef.current?.key === slipCacheKey) {
        return { blob: cachedBlobRef.current.blob, url: cachedBlobRef.current.url };
      }

      isGeneratingRef.current = true;
      setIsGenerating(true);
      setErrorMessage("");

      try {
        const result = await renderSlipToPngBlob({
          type,
          isVendor,
          shopName,
          shopAddress: shopProfile?.address || "Main Road, Winder, Balochistan",
          shopPhone: agencyPhone,
          customerName,
          customerAddress,
          customerPhone,
          docNo,
          documentData,
          grandTotal,
          effectivePaid,
          prevBal,
          totalBal,
        });

        const objectUrl = URL.createObjectURL(result.blob);
        if (cachedBlobRef.current?.url) {
          try {
            URL.revokeObjectURL(cachedBlobRef.current.url);
          } catch {}
        }
        cachedBlobRef.current = { key: slipCacheKey, blob: result.blob, url: objectUrl };
        setPreviewImg(objectUrl);
        return { blob: result.blob, url: objectUrl };
      } catch (err: any) {
        const errMsg = err?.message || "Image generation failed. Please try Text mode or refresh.";
        setErrorMessage(errMsg);
        setStatus("error");
        throw err;
      } finally {
        isGeneratingRef.current = false;
        setIsGenerating(false);
      }
    },
    [
      slipCacheKey,
      type,
      isVendor,
      shopName,
      shopProfile?.address,
      agencyPhone,
      customerName,
      customerAddress,
      customerPhone,
      docNo,
      documentData,
      grandTotal,
      effectivePaid,
      prevBal,
      totalBal,
    ]
  );

  // Lazy preview generation: ONLY triggers when activeMode === "image", never in "text" mode
  useEffect(() => {
    if (!isOpen || activeMode !== "image") return;
    if (cachedBlobRef.current?.key === slipCacheKey) {
      setPreviewImg(cachedBlobRef.current.url);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        generateOrGetCachedSlip(false).catch(() => {});
      }
    }, 50);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, activeMode, slipCacheKey, generateOrGetCachedSlip]);

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2500);
    } catch {
      setInfoNotice("Clipboard access blocked by browser. Select and copy the preview text manually.");
    }
  };

  const handleCopyImageOnly = async () => {
    try {
      const { blob } = await generateOrGetCachedSlip(false);
      if (typeof navigator !== "undefined" && navigator.clipboard && (window as any).ClipboardItem) {
        await navigator.clipboard.write([new (window as any).ClipboardItem({ "image/png": blob })]);
        setImageCopied(true);
        setInfoNotice("");
        setTimeout(() => setImageCopied(false), 3000);
      } else {
        setInfoNotice("Image clipboard copy is not supported on this browser. Please use Download PNG.");
      }
    } catch {
      setInfoNotice("Clipboard permission denied by browser. The PNG file has been prepared for download instead.");
    }
  };

  const triggerPngDownload = useCallback(
    (objectUrl: string) => {
      const link = document.createElement("a");
      const namePart = (party?.name || party?.companyName || customerName || "party").replace(/[^a-zA-Z0-9]/g, "_");
      link.download = `${type}_${namePart}_${docNo !== "-" ? docNo : Date.now()}.png`;
      link.href = objectUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    },
    [party?.name, party?.companyName, customerName, type, docNo]
  );

  const handleDownload = async () => {
    try {
      const { url } = await generateOrGetCachedSlip(false);
      triggerPngDownload(url);
    } catch {}
  };

  const handlePrint = async () => {
    try {
      const { url } = await generateOrGetCachedSlip(false);
      const printWindow = window.open("", "_blank");
      if (!printWindow) {
        setInfoNotice("Popup blocked by browser. Allow popups or download PNG to print.");
        return;
      }
      printWindow.document.write(`
        <html>
          <head>
            <title>Print ${type}</title>
            <style>
              body { margin: 0; display: flex; justify-content: center; align-items: center; min-height: 100vh; background: #fff; }
              img { max-width: 100%; height: auto; display: block; }
              @media print { body { background: white; } img { width: 100%; height: auto; } }
            </style>
          </head>
          <body>
            <img src="${url}" />
            <script>
              window.onload = function() {
                window.print();
                setTimeout(function() { window.close(); }, 500);
              };
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();
    } catch {}
  };

  // SEND PICTURE VIA WHATSAPP (non-blocking, single-pass cached Blob)
  const handleSendImage = async () => {
    if (isSendingRef.current || isSending) return;
    const phoneCheck = formatWhatsAppPhone(phone);
    if (!phoneCheck.valid) {
      setErrorMessage(phoneCheck.error || "Please enter a valid WhatsApp number.");
      setStatus("error");
      return;
    }

    isSendingRef.current = true;
    setIsSending(true);
    setStatus("idle");
    setErrorMessage("");
    setInfoNotice("");
    setFallbackWaUrl(null);

    try {
      const { blob, url } = await generateOrGetCachedSlip(false);
      const partyNameStr = (party?.name || party?.companyName || customerName || "Party").replace(/[^a-zA-Z0-9]/g, "_");
      const filename = `${type}_${partyNameStr}.png`;

      // Mobile Web Share API (Android Chrome / iOS Safari)
      if (typeof navigator !== "undefined" && (navigator as any).canShare) {
        try {
          const file = new File([blob], filename, { type: "image/png" });
          if ((navigator as any).canShare({ files: [file] })) {
            await (navigator as any).share({
              files: [file],
              title: `${type} - ${customerName}`,
              text: `Here is your ${type.toLowerCase()} picture slip.`,
            });
            setStatus("success");
            return;
          }
        } catch {
          // User canceled native sheet or unsupported desktop share -> continue with clipboard/download flow
        }
      }

      // Desktop Clipboard Copy (Ctrl+V in WhatsApp Web)
      let copied = false;
      if (typeof navigator !== "undefined" && navigator.clipboard && (window as any).ClipboardItem) {
        try {
          await navigator.clipboard.write([new (window as any).ClipboardItem({ "image/png": blob })]);
          copied = true;
          setImageCopied(true);
        } catch {
          setInfoNotice("Clipboard permission blocked — picture downloaded as PNG so you can drag/attach it into WhatsApp.");
        }
      }

      // Reliable PNG download backup
      triggerPngDownload(url);

      // Open WhatsApp conversation safely with popup-blocker detection
      const waUrl = `https://api.whatsapp.com/send?phone=${phoneCheck.clean}`;
      const win = window.open(waUrl, "_blank", "noopener,noreferrer");
      if (!win) {
        setFallbackWaUrl(waUrl);
        setInfoNotice(
          copied
            ? "Popup was blocked by Chrome. Image copied & downloaded — click the WhatsApp link below to open chat."
            : "Popup was blocked by Chrome. Click the WhatsApp link below to open chat and attach the downloaded PNG."
        );
      }

      // Non-blocking audit log
      fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientName: customerName,
          recipientPhone: phoneCheck.clean,
          type,
          referenceId: docNo !== "-" ? docNo : "",
          message: `Picture ${type} shared via WhatsApp`,
          useWebFallback: true,
        }),
      }).catch(() => {});

      setStatus("success");
    } catch (e: any) {
      setStatus("error");
      setErrorMessage(e?.message || "An error occurred while preparing picture.");
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  };

  // SEND TEXT MESSAGE VIA WHATSAPP (100% independent — NEVER touches canvas or image generation)
  const handleSendText = () => {
    if (isSendingRef.current || isSending) return;
    const phoneCheck = formatWhatsAppPhone(phone);
    if (!phoneCheck.valid) {
      setErrorMessage(phoneCheck.error || "Please enter a valid WhatsApp number.");
      setStatus("error");
      return;
    }

    isSendingRef.current = true;
    setIsSending(true);
    setStatus("idle");
    setErrorMessage("");
    setInfoNotice("");
    setFallbackWaUrl(null);

    try {
      const encodedMsg = encodeURIComponent(message || "");
      const waUrl = `https://api.whatsapp.com/send?phone=${phoneCheck.clean}&text=${encodedMsg}`;

      const win = window.open(waUrl, "_blank", "noopener,noreferrer");
      if (!win) {
        setFallbackWaUrl(waUrl);
        setInfoNotice("Popup blocked by browser. Click 'Open WhatsApp Chat' below to send your text message.");
      }

      fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientName: customerName,
          recipientPhone: phoneCheck.clean,
          type,
          referenceId: docNo !== "-" ? docNo : "",
          message,
          useWebFallback: true,
        }),
      }).catch(() => {});

      setStatus("success");
    } catch (e: any) {
      setStatus("error");
      setErrorMessage(e?.message || "An error occurred while opening WhatsApp.");
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 md:p-6 bg-slate-950/80 animate-in fade-in duration-150">
      <div className="bg-white dark:bg-slate-900 w-full max-w-5xl rounded-[2rem] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[94vh]">
        {/* Header with Mode Switcher */}
        <div className="bg-gradient-to-r from-[#25D366] via-emerald-600 to-[#128C7E] px-6 py-4 text-white flex flex-wrap justify-between items-center gap-3 shrink-0 shadow-md">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white/20 rounded-2xl">
              <MessageCircle size={24} className="fill-white/30 text-white" />
            </div>
            <div>
              <h3 className="font-black text-lg tracking-tight flex items-center gap-2">
                WhatsApp {isStatement ? "Statement" : "Bill"}
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-white/20 tracking-wider">
                  {activeMode === "image" ? "Picture Mode" : "Text Mode"}
                </span>
              </h3>
              <p className="text-white/90 text-xs font-semibold">
                Share {isStatement ? "Account Statement" : "Invoice Bill"} with {customerName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex bg-black/20 p-1 rounded-2xl border border-white/10">
              <button
                type="button"
                onClick={() => setActiveMode("image")}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                  activeMode === "image"
                    ? "bg-white text-emerald-800 shadow-md"
                    : "text-white/85 hover:text-white hover:bg-white/10"
                }`}
              >
                <Camera size={14} />
                Picture Slip
              </button>
              <button
                type="button"
                onClick={() => setActiveMode("text")}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                  activeMode === "text"
                    ? "bg-white text-emerald-800 shadow-md"
                    : "text-white/85 hover:text-white hover:bg-white/10"
                }`}
              >
                <FileText size={14} />
                Text Message
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="text-white/80 hover:text-white transition-colors bg-black/10 hover:bg-black/30 p-2.5 rounded-full"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 bg-slate-50 dark:bg-slate-950">
          {/* Left Side: Preview */}
          <div className="lg:col-span-7 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm overflow-hidden">
            {activeMode === "image" ? (
              <div className="flex flex-col h-full">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-3">
                  <div className="flex items-center gap-2">
                    <Camera size={14} className="text-[#25D366]" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Picture Slip Preview
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyImageOnly}
                      disabled={isGenerating}
                      className="flex items-center gap-1.5 px-3 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg transition-all disabled:opacity-50"
                      title="Copy Picture directly to Clipboard"
                    >
                      <Copy size={12} />
                      {imageCopied ? "Copied!" : "Copy Picture"}
                    </button>
                    {previewImg && (
                      <button
                        type="button"
                        onClick={handleDownload}
                        className="flex items-center gap-1.5 px-3 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg transition-all"
                        title="Download Picture as PNG"
                      >
                        <Download size={12} />
                        PNG
                      </button>
                    )}
                    {previewImg && (
                      <button
                        type="button"
                        onClick={handlePrint}
                        className="flex items-center gap-1.5 px-3 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg transition-all"
                        title="Print Picture Slip"
                      >
                        <Printer size={12} />
                        Print
                      </button>
                    )}
                  </div>
                </div>

                {/* Picture Slip Rendering Area */}
                <div className="flex-1 overflow-y-auto p-2 bg-slate-100 dark:bg-slate-950/60 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center min-h-[380px] max-h-[55vh]">
                  {isGenerating ? (
                    <div className="flex flex-col items-center justify-center p-8 text-slate-400 gap-3">
                      <RefreshCw size={28} className="animate-spin text-[#25D366]" />
                      <p className="text-xs font-bold tracking-wider">Generating crisp picture slip...</p>
                    </div>
                  ) : previewImg ? (
                    <img
                      src={previewImg}
                      alt="WhatsApp Slip Preview"
                      className="max-w-full h-auto rounded-lg shadow-md border border-slate-200/80 object-contain max-h-[52vh]"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center p-8 text-slate-400 gap-2">
                      <Camera size={32} className="text-slate-300" />
                      <button
                        type="button"
                        onClick={() => generateOrGetCachedSlip(true).catch(() => {})}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md transition-all"
                      >
                        Click to Render Picture
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-3 p-2.5 bg-emerald-50 dark:bg-emerald-950/30 rounded-xl border border-emerald-200/60 dark:border-emerald-900/40 text-[11px] text-emerald-900 dark:text-emerald-300 font-bold flex items-center justify-between">
                  <span>📸 Picture format ready for WhatsApp</span>
                  <button
                    type="button"
                    onClick={() => generateOrGetCachedSlip(true).catch(() => {})}
                    disabled={isGenerating}
                    className="flex items-center gap-1 text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50"
                  >
                    <RefreshCw size={11} className={isGenerating ? "animate-spin" : ""} />
                    Refresh
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col h-full">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-3">
                  <div className="flex items-center gap-2">
                    <FileText size={14} className="text-[#25D366]" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Text Message Preview
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyMessage}
                    className="flex items-center gap-1.5 px-3 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg transition-all"
                  >
                    <Copy size={12} />
                    {copySuccess ? "Copied!" : "Copy Text"}
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 bg-[#EFEAE2] dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed select-text min-h-[380px] max-h-[55vh] shadow-inner">
                  {message}
                </div>

                <div className="mt-3 p-2.5 bg-slate-100 dark:bg-slate-800/50 rounded-xl text-[11px] text-slate-500 dark:text-slate-400 font-medium flex items-center justify-between">
                  <span>💬 Fast lightweight WhatsApp text message (zero canvas overhead)</span>
                </div>
              </div>
            )}
          </div>

          {/* Right Side: Action Panel & Recipient Details */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
            <div className="space-y-4">
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700/60">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                  Recipient ({isVendor ? "Vendor" : "Customer"})
                </span>
                <p className="font-black text-sm text-slate-900 dark:text-white">{customerName}</p>
                <p className="text-xs text-slate-500 font-semibold">{customerAddress}</p>
              </div>

              {status === "success" && (
                <div className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 p-4 rounded-xl flex items-start gap-3 border border-emerald-200 dark:border-emerald-800">
                  <CheckCircle size={20} className="shrink-0 mt-0.5 text-emerald-600" />
                  <div>
                    <p className="text-xs font-black uppercase tracking-wide">
                      {fallbackWaUrl ? "Ready for WhatsApp!" : "WhatsApp Opened!"}
                    </p>
                    {activeMode === "image" ? (
                      <p className="text-[11px] font-medium mt-1 leading-snug">
                        {imageCopied
                          ? "📋 Picture copied to clipboard & downloaded! Press Ctrl + V in WhatsApp to send."
                          : "📥 Picture downloaded as PNG! Attach it directly in the WhatsApp chat window."}
                      </p>
                    ) : (
                      <p className="text-[11px] font-medium mt-1 leading-snug">
                        Text message prepared in WhatsApp chat bar ready to send!
                      </p>
                    )}
                  </div>
                </div>
              )}

              {status === "error" && (
                <div className="bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 p-3.5 rounded-xl flex items-center gap-3 border border-rose-200 dark:border-rose-800">
                  <AlertTriangle size={18} className="shrink-0 text-rose-600" />
                  <p className="text-xs font-bold">{errorMessage}</p>
                </div>
              )}

              {infoNotice && (
                <div className="bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 p-3.5 rounded-xl flex flex-col gap-2 border border-amber-200 dark:border-amber-800">
                  <p className="text-xs font-bold leading-snug">{infoNotice}</p>
                  {fallbackWaUrl && (
                    <a
                      href={fallbackWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#25D366] hover:bg-[#1EBE5D] text-white rounded-lg text-xs font-black w-fit"
                    >
                      <ExternalLink size={14} />
                      Open WhatsApp Chat
                    </a>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                  <Phone size={12} /> WhatsApp Phone Number
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 03335411558 or 923335411558"
                  className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-sm font-black focus:outline-none focus:border-[#25D366] focus:ring-2 focus:ring-[#25D366]/20 transition-all dark:text-white"
                />
              </div>

              {activeMode === "text" && (
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                    <FileText size={12} /> Edit Message Text (if needed)
                  </label>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={6}
                    className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium focus:outline-none focus:border-[#25D366] transition-all dark:text-white leading-relaxed font-mono"
                  />
                </div>
              )}

              {activeMode === "image" && (
                <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/20 rounded-xl border border-emerald-200/80 dark:border-emerald-900/40 text-[11px] text-emerald-900 dark:text-emerald-300 leading-relaxed space-y-1.5">
                  <p className="font-black flex items-center gap-1.5">
                    <Camera size={14} className="text-emerald-600" /> How Picture Sharing Works:
                  </p>
                  <ol className="list-decimal list-inside space-y-1 font-medium pl-1 text-[11px]">
                    <li>Click <b>&quot;Send Picture via WhatsApp&quot;</b> below.</li>
                    <li>Picture is <b>copied to clipboard</b> & downloaded.</li>
                    <li>WhatsApp Web chat opens automatically.</li>
                    <li>Press <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 border rounded font-mono font-black text-[10px]">Ctrl + V</kbd> to paste and send!</li>
                  </ol>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2">
              {activeMode === "image" ? (
                <button
                  type="button"
                  onClick={handleSendImage}
                  disabled={isSending || isGenerating}
                  className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#25D366] hover:bg-[#1EBE5D] text-white rounded-xl text-sm font-black shadow-lg shadow-[#25D366]/30 transition-all disabled:opacity-50"
                >
                  {isSending ? <RefreshCw size={18} className="animate-spin" /> : <Camera size={18} />}
                  {isSending ? "Preparing Picture..." : "Send Picture via WhatsApp"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSendText}
                  disabled={isSending}
                  className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#25D366] hover:bg-[#1EBE5D] text-white rounded-xl text-sm font-black shadow-lg shadow-[#25D366]/30 transition-all disabled:opacity-50"
                >
                  {isSending ? <RefreshCw size={18} className="animate-spin" /> : <Send size={18} />}
                  {isSending ? "Opening WhatsApp..." : "Send Text via WhatsApp"}
                </button>
              )}

              <div className="flex justify-between items-center pt-1">
                <button
                  type="button"
                  onClick={() => setActiveMode(activeMode === "image" ? "text" : "image")}
                  className="text-xs font-bold text-slate-500 hover:text-emerald-600 transition-colors"
                >
                  Switch to {activeMode === "image" ? "💬 Text Message" : "📸 Picture Slip"}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-all"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
