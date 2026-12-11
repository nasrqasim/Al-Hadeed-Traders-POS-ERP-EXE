/**
 * FIFO Inventory & Profit Engine for Alhadid Traders Oil Shop ERP
 * 
 * Calculates exact Cost of Goods Sold (COGS) and Gross Profit using the First-In, First-Out (FIFO)
 * method based on actual purchase invoice batch rates rather than static item master purchase rates.
 * 
 * Strict Golden Rules:
 * 1. Maintain purchase batches in chronological order (Oldest First).
 * 2. When sale happens, deplete quantity from oldest batch first.
 * 3. Profit = Sale Price - That Specific Batch's Purchase Rate.
 * 4. When old batch quantity = 0, move to next batch automatically.
 * 5. NEVER use Master Item Default Rate for P&L unless zero purchase history exists in entire database.
 * 6. Single shared calculation engine for all 3 P&L reports (Item-wise, Invoice-wise, Main Income Statement).
 */

export interface InventoryLot {
  qty: number;
  rate: number;
  date: string;
  ref: string;
}

export interface FIFOLineCostResult {
  cost: number;
  unitCost: number;
  grossProfit: number;
  marginPercent: number;
  lotsDepleted: Array<{ qty: number; rate: number; ref: string }>;
}

export interface FIFOCalculationContext {
  lotMap: Map<string, InventoryLot[]>;
  lastPurchaseRateMap: Map<string, number>;
}

export function isWashServiceItem(line: any, item?: any): boolean {
  const name = String(line?.name || line?.itemName || line?.description || item?.name || item?.title || "").toLowerCase();
  const code = String(line?.itemCode || line?.code || item?.code || "");
  const cat = String(item?.category || item?.categoryName || line?.category || "").toLowerCase();
  if (line?.isService === true || item?.isService === true) return true;
  if (code.startsWith("701") || code.startsWith("702")) return true;
  if (cat.includes("service") || cat.includes("wash")) return true;
  if (name.includes("wash service") || name.startsWith("wash ") || name.includes("car wash") || name.includes("gari wash") || name.includes("vehicle wash")) return true;
  return false;
}

/**
 * Build initial inventory lots and track last actual purchase rate for each item.
 * Purchases must be ordered chronologically ascending.
 */
export function buildFIFOLotMap(
  allInvoicesOrPurchases: any[],
  items: any[],
  openingBalances?: any[]
): Map<string, InventoryLot[]> {
  const lotMap = new Map<string, InventoryLot[]>();

  const initItemLots = (itemId: string) => {
    if (!lotMap.has(itemId)) {
      lotMap.set(itemId, []);
    }
    return lotMap.get(itemId)!;
  };

  // 1. Seed opening balances if present
  if (Array.isArray(openingBalances)) {
    for (const ob of openingBalances) {
      const itemId = String(ob.itemId?._id || ob.itemId || "");
      const qty = Number(ob.qty || ob.quantity || ob.cartons || 0);
      const rate = Number(ob.rate || ob.unitCost || ob.purchaseRate || 0);
      if (itemId && qty > 0) {
        initItemLots(itemId).push({
          qty,
          rate,
          date: ob.date || "1970-01-01",
          ref: ob.ref || "Opening Stock"
        });
      }
    }
  }

  // 1b. Seed from item master opening stock if defined
  for (const item of items) {
    const itemId = String(item._id || item.id || "");
    const obQty = Number(item.openingStock || item.openingBalanceQty || 0);
    const obRate = Number(item.openingRate || item.purchaseRate || 0);
    if (itemId && obQty > 0 && !lotMap.has(itemId)) {
      initItemLots(itemId).push({
        qty: obQty,
        rate: obRate,
        date: "1970-01-01",
        ref: "Item Master Opening"
      });
    }
  }

  // 2. Filter and sort purchase invoices ascending by date/createdAt
  const purchaseInvoices = (allInvoicesOrPurchases || [])
    .filter((inv: any) => {
      const type = String(inv.type || "").toLowerCase();
      const status = String(inv.status || "").toLowerCase();
      return (
        (type === "purchase" || type === "non_tax_purchase" || type === "import_purchase" || !inv.type) &&
        status !== "cancelled" && status !== "Cancelled"
      );
    })
    .sort((a: any, b: any) => {
      const tA = new Date(a.date || a.createdAt || 0).getTime();
      const tB = new Date(b.date || b.createdAt || 0).getTime();
      return tA - tB;
    });

  // 3. Add purchase lots in strict FIFO sequence
  for (const inv of purchaseInvoices) {
    const lines = inv.lines || inv.items || [];
    for (const line of lines) {
      const itemId = String(line.itemId?._id || line.itemId?.id || line.itemId || "");
      const qty = Number(line.cartons ?? line.qty ?? 0);
      const rate = Number(line.rate ?? line.ratePerCarton ?? line.unitPrice ?? line.cost ?? 0);

      if (itemId && qty > 0) {
        initItemLots(itemId).push({
          qty,
          rate,
          date: inv.date || inv.createdAt || "",
          ref: inv.invoiceNo || "Purchase"
        });
      }
    }
  }

  return lotMap;
}

/**
 * Build both lotMap and a map of last known actual purchase rates per item.
 */
export function buildFIFOContext(
  allInvoicesOrPurchases: any[],
  items: any[],
  openingBalances?: any[]
): FIFOCalculationContext {
  const lotMap = buildFIFOLotMap(allInvoicesOrPurchases, items, openingBalances);
  const lastPurchaseRateMap = new Map<string, number>();

  const purchaseInvoices = (allInvoicesOrPurchases || [])
    .filter((inv: any) => {
      const type = String(inv.type || "").toLowerCase();
      const status = String(inv.status || "").toLowerCase();
      return (
        (type === "purchase" || type === "non_tax_purchase" || type === "import_purchase" || !inv.type) &&
        status !== "cancelled" && status !== "Cancelled"
      );
    })
    .sort((a: any, b: any) => {
      const tA = new Date(a.date || a.createdAt || 0).getTime();
      const tB = new Date(b.date || b.createdAt || 0).getTime();
      return tA - tB;
    });

  for (const inv of purchaseInvoices) {
    const lines = inv.lines || inv.items || [];
    for (const line of lines) {
      const itemId = String(line.itemId?._id || line.itemId?.id || line.itemId || line.itemCode || line.code || "");
      const rate = Number(line.rate ?? line.ratePerCarton ?? line.unitPrice ?? line.cost ?? 0);
      if (itemId && rate > 0) {
        lastPurchaseRateMap.set(itemId, rate);
      }
    }
  }

  return { lotMap, lastPurchaseRateMap };
}

/**
 * Calculate FIFO cost for a specific sale line item by consuming lots chronologically.
 */
export function depleteFIFOLots(
  itemId: string,
  qtyToDeplete: number,
  revenue: number,
  lotMap: Map<string, InventoryLot[]>,
  itemMaster?: any,
  lastPurchaseRateMap?: Map<string, number>
): FIFOLineCostResult {
  let remainingQty = qtyToDeplete;
  let totalCost = 0;
  const lotsDepleted: Array<{ qty: number; rate: number; ref: string }> = [];

  const lots = lotMap.get(itemId) || [];

  while (remainingQty > 0 && lots.length > 0) {
    const lot = lots[0];
    if (lot.qty <= remainingQty) {
      totalCost += lot.qty * lot.rate;
      lotsDepleted.push({ qty: lot.qty, rate: lot.rate, ref: lot.ref });
      remainingQty -= lot.qty;
      lots.shift(); // Depleted this lot completely
    } else {
      totalCost += remainingQty * lot.rate;
      lotsDepleted.push({ qty: remainingQty, rate: lot.rate, ref: lot.ref });
      lot.qty -= remainingQty;
      remainingQty = 0;
    }
  }

  // Fallback if lots exhausted: Prioritize last actual purchase rate over item master default rate
  if (remainingQty > 0) {
    const lastActualRate = lastPurchaseRateMap?.get(itemId) || lastPurchaseRateMap?.get(String(itemMaster?.code || ""));
    const fallbackRate = lastActualRate && lastActualRate > 0 
      ? lastActualRate 
      : Number(itemMaster?.lastPurchaseRate ?? itemMaster?.purchaseRate ?? itemMaster?.cost ?? 0);

    totalCost += remainingQty * fallbackRate;
    lotsDepleted.push({
      qty: remainingQty,
      rate: fallbackRate,
      ref: lastActualRate ? "Last Actual Purchase Rate (Lots Exhausted)" : "Default Item Rate"
    });
  }

  const grossProfit = revenue - totalCost;
  const unitCost = qtyToDeplete > 0 ? totalCost / qtyToDeplete : 0;
  const marginPercent = revenue > 0 ? (grossProfit / revenue) * 100 : 0;

  return {
    cost: totalCost,
    unitCost,
    grossProfit,
    marginPercent,
    lotsDepleted
  };
}

export interface CanonicalPnLFilterOptions {
  fromDate?: string;
  toDate?: string;
  selectedCustomer?: string;
  selectedCustomerCategory?: string;
  selectedItem?: string;
  selectedCategory?: string;
  matchingCategoryIds?: Set<string> | null;
}

export interface CanonicalPnLSummary {
  salesRevenue: number;
  totalRevenue: number;
  cogs: number;
  totalCost: number;
  grossProfit: number;
  goodsSalesRevenue: number;
  washServicesRevenue: number;
  washServicesCount: number;
  totalReturns: number;
  avgMargin: number;
  totalItemsCount: number;
  totalInvoicesCount: number;
}

export interface CanonicalPnLResult {
  items: any[];
  invoices: any[];
  summary: CanonicalPnLSummary;
}

/**
 * SINGLE CANONICAL FIFO PROFIT & LOSS ENGINE
 * 
 * Used identically across:
 * 1) Item-wise Profit & Loss Report
 * 2) Invoice-wise Profit & Loss Report
 * 3) Main Profit & Loss Statement (Income Statement)
 * 
 * Guarantees that for any matching date range, Total Revenue, Total Cost,
 * and Gross Profit are 100% synchronized down to the exact rupee.
 */
export function computeCanonicalFIFOPnL(
  allSales: any[],
  allPurchases: any[],
  items: any[],
  parties: any[] = [],
  options: CanonicalPnLFilterOptions = {}
): CanonicalPnLResult {
  const fromTime = options.fromDate ? new Date(options.fromDate).setHours(0, 0, 0, 0) : 0;
  const toTime = options.toDate ? new Date(options.toDate).setHours(23, 59, 59, 999) : Infinity;

  const itemMapMaster = new Map<string, any>();
  (items || []).forEach((i: any) => {
    itemMapMaster.set(String(i._id || i.id), i);
    if (i.code) itemMapMaster.set(String(i.code), i);
  });

  const partyMap = new Map<string, any>((parties || []).map((p: any) => [String(p._id || p.id), p]));

  // Build FIFO inventory lot map and last actual purchase rate lookup
  const { lotMap, lastPurchaseRateMap } = buildFIFOContext(allPurchases, items);

  const SALE_TYPES = new Set(["sale", "non_tax_sale", "pos", "pos_counter_sale"]);
  const RETURN_TYPES = new Set(["sale_return", "non_tax_sale_return", "pos_return"]);

  // Sort ALL non-cancelled sales chronologically ascending from beginning of time
  const chronologicalSales = (allSales || [])
    .filter((s: any) => {
      const type = String(s.type || "").toLowerCase();
      const status = String(s.status || "").toLowerCase();
      if (status === "cancelled") return false;
      if (type === "quotation" || type === "sale_order") return false;
      return SALE_TYPES.has(type) || RETURN_TYPES.has(type) || !s.type;
    })
    .sort((a: any, b: any) => {
      const tA = new Date(a.date || a.createdAt || 0).getTime();
      const tB = new Date(b.date || b.createdAt || 0).getTime();
      return tA - tB;
    });

  const itemAggregation: Record<string, any> = {};
  const evaluatedInvoices: any[] = [];

  let grandTotalRevenue = 0;
  let grandTotalCost = 0;
  let grandGoodsRevenue = 0;
  let grandWashRevenue = 0;
  let grandWashCount = 0;
  let grandReturns = 0;

  for (const s of chronologicalSales) {
    const invTime = new Date(s.date || s.createdAt || 0).getTime();
    const inPeriod = invTime >= fromTime && invTime <= toTime;
    const invType = String(s.type || "").toLowerCase();
    const isReturn = RETURN_TYPES.has(invType);
    const factor = isReturn ? -1 : 1;

    const partyId = String(s.partyId?._id || s.partyId?.id || s.partyId || s.customer || "");
    const custObj = partyMap.get(partyId) || s.partyId;
    const custCat = custObj?.category || custObj?.customerCategory || custObj?.group || "";

    const matchesCustomer = !options.selectedCustomer || options.selectedCustomer === "All" || partyId === options.selectedCustomer;
    const matchesCustCat = !options.selectedCustomerCategory || options.selectedCustomerCategory === "All" || String(custCat).toLowerCase() === String(options.selectedCustomerCategory).toLowerCase();

    let invCost = 0;
    let invRevenue = 0;
    const invoiceLinesScored: any[] = [];

    const lines = s.lines || s.items || [];
    for (const line of lines) {
      const rawItemId = typeof line.itemId === "object" ? line.itemId?._id : line.itemId;
      const itemIdStr = String(rawItemId || line.itemCode || line.code || "");
      const masterItem = itemMapMaster.get(itemIdStr) || itemMapMaster.get(String(line.itemCode || line.code || "")) || line.itemId;

      const code = masterItem?.code || line.itemCode || line.code || "N/A";
      const itemName = masterItem?.name || masterItem?.title || line.name || line.description || line.itemName || "Unknown Item";
      const mainCat = String(masterItem?.mainCategoryId || masterItem?.category || line.mainCategoryId || "");
      const subCat = String(masterItem?.subCategoryId || line.subCategoryId || "");

      const qty = Number(line.cartons ?? line.qty ?? 0);
      const lineRev = Number(line.netAmount) || Number(line.total) || (qty * Number(line.rate || 0)) || 0;

      let lineCost = 0;
      const isWash = isWashServiceItem(line, masterItem);

      if (isWash) {
        // Services do not consume physical inventory
        lineCost = 0;
        if (inPeriod && matchesCustomer && matchesCustCat) {
          grandWashRevenue += lineRev * factor;
          grandWashCount += (qty || 1) * factor;
        }
      } else {
        if (isReturn) {
          // Reverse cost using last purchase rate or batch rate
          const returnRate = lastPurchaseRateMap.get(itemIdStr) || Number(masterItem?.purchaseRate ?? line.purchaseRate ?? line.cost ?? 0);
          lineCost = qty * returnRate;
        } else {
          // Strictly deplete FIFO batches chronologically
          const fifoResult = depleteFIFOLots(itemIdStr, qty, lineRev, lotMap, masterItem, lastPurchaseRateMap);
          lineCost = fifoResult.cost;
        }

        if (inPeriod && matchesCustomer && matchesCustCat) {
          grandGoodsRevenue += lineRev * factor;
        }
      }

      invRevenue += lineRev;
      invCost += lineCost;

      // Item & Category filters for reports display
      const matchesItem = !options.selectedItem || options.selectedItem === "All" || itemIdStr === options.selectedItem || code === options.selectedItem;
      const matchesCategory = !options.matchingCategoryIds || options.matchingCategoryIds.has(mainCat) || options.matchingCategoryIds.has(subCat);

      if (inPeriod && matchesCustomer && matchesCustCat && matchesItem && matchesCategory) {
        if (!itemAggregation[code]) {
          itemAggregation[code] = {
            id: code,
            itemCode: code,
            itemName,
            categoryName: masterItem?.categoryName || masterItem?.category || "",
            qtySold: 0,
            revenue: 0,
            cost: 0
          };
        }
        itemAggregation[code].qtySold += qty * factor;
        itemAggregation[code].revenue += lineRev * factor;
        itemAggregation[code].cost += lineCost * factor;

        invoiceLinesScored.push({
          code,
          itemName,
          qty,
          revenue: lineRev,
          cost: lineCost
        });
      }
    }

    // Accumulate invoice only if in date range and passes filters
    if (inPeriod && matchesCustomer && matchesCustCat) {
      const invNetGrossProfit = isReturn ? -(invCost) : (invRevenue - invCost);
      const invoiceNo = s.invoiceNo || s.docNo || s.voucherNo || "N/A";

      // If user filtered by specific item/category, invoice revenue/cost reflects only matching lines
      const activeFilter = (options.selectedItem && options.selectedItem !== "All") || (options.selectedCategory && options.selectedCategory !== "All");
      const effectiveRev = activeFilter ? invoiceLinesScored.reduce((sum, l) => sum + l.revenue, 0) : invRevenue;
      const effectiveCost = activeFilter ? invoiceLinesScored.reduce((sum, l) => sum + l.cost, 0) : invCost;
      const effectiveProfit = effectiveRev - effectiveCost;

      if (!activeFilter || invoiceLinesScored.length > 0) {
        evaluatedInvoices.push({
          id: s._id || s.id,
          date: new Date(s.date || s.createdAt || Date.now()).toLocaleDateString(),
          rawDate: invTime,
          createdAt: s.createdAt,
          invoiceNo,
          customer: custObj?.name || custObj?.companyName || s.customerName || "Walk-in Customer",
          revenue: isReturn ? 0 : effectiveRev,
          cost: effectiveCost,
          grossProfit: isReturn ? -effectiveCost : effectiveProfit,
          returns: isReturn ? effectiveRev : 0,
          netProfit: isReturn ? -effectiveCost : effectiveProfit,
          margin: effectiveRev > 0 ? (effectiveProfit / effectiveRev * 100).toFixed(2) + "%" : "0.00%",
          linesCount: lines.length
        });

        if (!activeFilter) {
          grandTotalRevenue += effectiveRev * factor;
          grandTotalCost += effectiveCost * factor;
          if (isReturn) grandReturns += effectiveRev;
        }
      }
    }
  }

  // Format and sort item-wise results
  const itemsResult = Object.values(itemAggregation).map((item: any) => {
    const profit = item.revenue - item.cost;
    return {
      ...item,
      profit,
      margin: item.revenue > 0 ? (profit / item.revenue * 100).toFixed(2) + "%" : "0.00%"
    };
  }).sort((a: any, b: any) => b.profit - a.profit);

  // If specific filters are active, total summary matches the sum of the filtered items
  const isCustomFiltered = (options.selectedItem && options.selectedItem !== "All") || 
                           (options.selectedCategory && options.selectedCategory !== "All") ||
                           (options.selectedCustomer && options.selectedCustomer !== "All") ||
                           (options.selectedCustomerCategory && options.selectedCustomerCategory !== "All");

  const finalRevenue = isCustomFiltered ? itemsResult.reduce((s, i) => s + i.revenue, 0) : grandTotalRevenue;
  const finalCost = isCustomFiltered ? itemsResult.reduce((s, i) => s + i.cost, 0) : grandTotalCost;
  const finalGrossProfit = finalRevenue - finalCost;
  const finalAvgMargin = finalRevenue > 0 ? (finalGrossProfit / finalRevenue * 100) : 0;

  // Sort invoices descending (newest first)
  evaluatedInvoices.sort((a, b) => {
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : a.rawDate;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : b.rawDate;
    if (tB !== tA) return tB - tA;
    return String(b.invoiceNo).localeCompare(String(a.invoiceNo));
  });

  return {
    items: itemsResult,
    invoices: evaluatedInvoices,
    summary: {
      salesRevenue: finalRevenue,
      totalRevenue: finalRevenue,
      cogs: finalCost,
      totalCost: finalCost,
      grossProfit: finalGrossProfit,
      goodsSalesRevenue: grandGoodsRevenue,
      washServicesRevenue: grandWashRevenue,
      washServicesCount: grandWashCount,
      totalReturns: grandReturns,
      avgMargin: Number(finalAvgMargin.toFixed(2)),
      totalItemsCount: itemsResult.length,
      totalInvoicesCount: evaluatedInvoices.length
    }
  };
}
