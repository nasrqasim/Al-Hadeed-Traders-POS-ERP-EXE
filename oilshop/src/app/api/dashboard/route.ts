import { ok } from "@/lib/api";
import { getAllParties } from "@/lib/firestore/partiesRepository";
import { getAllInvoices } from "@/lib/firestore/invoicesRepository";
import { getAllItems } from "@/lib/firestore/itemsRepository";
import { 
  getAllCashReceipts, 
  getAllCashPayments, 
  getAllBankReceipts, 
  getAllBankPayments 
} from "@/lib/firestore/paymentsRepository";
import { getDocuments } from "@/lib/firestore/genericRepository";
import { 
  calculateCashBankLedger, 
  calculateCustomerBalance, 
  calculateVendorBalance,
  matchesEntity
} from "@/lib/centralizedBalanceService";
import { computeCanonicalFIFOPnL } from "@/lib/fifoProfitEngine";

function getPKTTodayStr(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
  } catch {
    const now = new Date(Date.now() + 5 * 60 * 60 * 1000);
    return now.toISOString().slice(0, 10);
  }
}

function getDayStr(d: any): string {
  if (!d) return "";
  if (typeof d === "string") {
    const trimmed = d.trim();
    // Preserve calendar date strings and midnight-UTC date-picker timestamps
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || /T00:00:00(\.\d+)?Z$/i.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      try {
        return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(parsed);
      } catch {
        return parsed.toISOString().slice(0, 10);
      }
    }
    return trimmed.slice(0, 10);
  }
  try {
    const dt = typeof d === "object" && (d.seconds || d._seconds)
      ? new Date((d.seconds || d._seconds) * 1000)
      : new Date(d);
    if (isNaN(dt.getTime())) return "";
    // If midnight UTC, keep UTC calendar date
    if (dt.getUTCHours() === 0 && dt.getUTCMinutes() === 0 && dt.getUTCSeconds() === 0) {
      return dt.toISOString().slice(0, 10);
    }
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(dt);
    } catch {
      return dt.toISOString().slice(0, 10);
    }
  } catch {
    return "";
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date");
    const targetDateStr = dateParam ? dateParam.slice(0, 10) : getPKTTodayStr();

    const [
      allParties,
      allInvoices,
      allCR,
      allCP,
      allBR,
      allBP,
      allItems,
      allOtherIncomesRaw,
      allIncomesRaw,
      allExpenses,
      allAdvances,
      allLoans,
      accounts,
      allJournalEntries
    ] = await Promise.all([
      getAllParties(),
      getAllInvoices(),
      getAllCashReceipts(),
      getAllCashPayments(),
      getAllBankReceipts(),
      getAllBankPayments(),
      getAllItems(),
      getDocuments("other_incomes").catch(() => []),
      getDocuments("incomes").catch(() => []),
      getDocuments("expenses").catch(() => []),
      getDocuments("salary_advances").catch(() => []),
      getDocuments("salary_loans").catch(() => []),
      getDocuments("accounts").catch(() => []),
      getDocuments("journal_entries").catch(() => [])
    ]);

    const seenOiIds = new Set<string>();
    const allOtherIncomes: any[] = [];
    for (const inc of [...(allOtherIncomesRaw || []), ...(allIncomesRaw || [])]) {
      const key = String(inc._id || inc.id || "");
      if (key && seenOiIds.has(key)) continue;
      if (key) seenOiIds.add(key);
      allOtherIncomes.push(inc);
    }

    const customers = allParties.filter((p: any) => p.type === "Customer");
    const vendors = allParties.filter((p: any) => p.type === "Vendor");

    const lowStockCount = allItems.filter((i: any) => {
      if (i.isService === true || i.type === "service") return false;
      const qty = Number(i.stockQtyCartons) || Number(i.currentStock) || Number(i.stockQty) || 0;
      const reorder = i.reorderLevel || 0;
      return qty <= reorder;
    }).length;

    // 1. Today's Sales, Purchases & Returns
    const salesTodayInvs = allInvoices.filter((i: any) =>
      ["sale", "non_tax_sale", "challan", "pos", "pos_counter_sale", "tax_sale", "sale_invoice"].includes(i.type) &&
      getDayStr(i.date || i.createdAt) === targetDateStr &&
      i.status !== "cancelled" && i.status !== "Cancelled"
    );
    const returnTodayInvs = allInvoices.filter((i: any) =>
      ["sale_return", "non_tax_sale_return", "pos_return"].includes(i.type) &&
      getDayStr(i.date || i.createdAt) === targetDateStr &&
      i.status !== "cancelled" && i.status !== "Cancelled"
    );
    const purchaseTodayInvs = allInvoices.filter((i: any) =>
      ["purchase", "non_tax_purchase", "import_purchase", "tax_purchase", "purchase_invoice"].includes(i.type) &&
      getDayStr(i.date || i.createdAt) === targetDateStr &&
      i.status !== "cancelled" && i.status !== "Cancelled"
    );
    const purchaseReturnTodayInvs = allInvoices.filter((i: any) =>
      ["purchase_return", "non_tax_purchase_return"].includes(i.type) &&
      getDayStr(i.date || i.createdAt) === targetDateStr &&
      i.status !== "cancelled" && i.status !== "Cancelled"
    );

    const salesToday = Math.round(
      salesTodayInvs.reduce((s: number, i: any) => s + (Number(i.totalAmount) || 0), 0) -
      returnTodayInvs.reduce((s: number, i: any) => s + (Number(i.totalAmount) || 0), 0)
    );
    const purchasesToday = Math.round(
      purchaseTodayInvs.reduce((s: number, i: any) => s + (Number(i.totalAmount) || 0), 0) -
      purchaseReturnTodayInvs.reduce((s: number, i: any) => s + (Number(i.totalAmount) || 0), 0)
    );

    // 2. Today's Operational Expenses & Other Income
    const isAnyPartyMatch = (p: any) => {
      const ref = p.partyId || p.vendor || p.vendorId || p.customer || p.customerId || p.party;
      if (!ref) return false;
      return allParties.some((party: any) =>
        matchesEntity(ref, String(party._id || party.id || ""), String(party.companyName || party.name || ""))
      );
    };

    let expensesToday = 0;
    allExpenses.forEach((e: any) => {
      if (e.status !== "Cancelled" && e.status !== "cancelled" && getDayStr(e.date || e.createdAt) === targetDateStr) {
        expensesToday += Number(e.amount) || 0;
      }
    });
    allCP.forEach((p: any) => {
      if (p.status !== "Cancelled" && p.status !== "cancelled" && getDayStr(p.date || p.createdAt) === targetDateStr && !isAnyPartyMatch(p)) {
        expensesToday += Number(p.amount) || 0;
      }
    });
    allBP.forEach((p: any) => {
      if (p.status !== "Cancelled" && p.status !== "cancelled" && getDayStr(p.date || p.createdAt) === targetDateStr && !isAnyPartyMatch(p)) {
        expensesToday += Number(p.amount) || 0;
      }
    });
    allAdvances.forEach((adv: any) => {
      if (adv.status !== "Cancelled" && adv.status !== "cancelled" && adv.status !== "Rejected" && getDayStr(adv.date || adv.createdAt) === targetDateStr) {
        expensesToday += Number(adv.amount) || 0;
      }
    });
    allLoans.forEach((loan: any) => {
      if (loan.status !== "Cancelled" && loan.status !== "cancelled" && loan.status !== "Rejected" && getDayStr(loan.date || loan.createdAt) === targetDateStr) {
        expensesToday += Number(loan.amount) || 0;
      }
    });
    expensesToday = Math.round(expensesToday);

    let otherIncomeToday = 0;
    allOtherIncomes.forEach((inc: any) => {
      if (getDayStr(inc.date || inc.createdAt) === targetDateStr && inc.status !== "cancelled" && inc.status !== "Cancelled") {
        otherIncomeToday += Number(inc.amount) || 0;
      }
    });
    otherIncomeToday = Math.round(otherIncomeToday);

    // 3. Canonical FIFO Net Profit Today (Sales Revenue - FIFO COGS + Wash Services + Other Income - Expenses)
    const canonicalToday = computeCanonicalFIFOPnL(allInvoices, allInvoices, allItems, [], {
      fromDate: targetDateStr,
      toDate: targetDateStr
    });
    const netProfitToday = Math.round(canonicalToday.summary.grossProfit + otherIncomeToday - expensesToday);

    // 4. Cash & Bank Balance (Unified with CashBankLedger single source of truth)
    const cashBankAccounts = accounts.filter((a: any) => 
      ["cash", "bank"].includes(String(a.type || "").toLowerCase()) ||
      ["1111", "1110"].includes(String(a.code || ""))
    );
    const initialCbOpening = cashBankAccounts.reduce((sum: number, a: any) => sum + (Number(a.openingBalance) || 0), 0);
    const { txs: cbTxs } = calculateCashBankLedger(
      initialCbOpening,
      allInvoices,
      allCR,
      allBR,
      allCP,
      allBP,
      allOtherIncomes,
      allExpenses,
      allAdvances,
      allLoans,
      allJournalEntries
    );

    let cbOpening = initialCbOpening;
    let cbReceipts = 0;
    let cbPayments = 0;
    cbTxs.forEach(t => {
      const dStr = getDayStr(t.date);
      if (dStr < targetDateStr) {
        cbOpening += (t.debit - t.credit);
      } else if (dStr === targetDateStr) {
        cbReceipts += t.debit;
        cbPayments += t.credit;
      }
    });
    const currentCashBank = Math.round(cbOpening + cbReceipts - cbPayments);

    // 5. Customer Receivables (Unified with Customer Balances & recalculatePartyBalance)
    let recOpening = 0;
    let recDebits = 0;
    let recCredits = 0;
    customers.forEach((cust: any) => {
      const n = String(cust.name || cust.companyName || "").toLowerCase();
      if (n.includes("walk-in") || n.includes("walking")) return;

      const res = calculateCustomerBalance(cust, allInvoices, allCR, allBR, allCP, allBP);
      recOpening += (Number(cust.openingBalance) || 0) + (Number(cust.manualDebit) || 0) - (Number(cust.manualCredit) || 0);
      res.txs.forEach(t => {
        const dStr = getDayStr(t.date);
        if (dStr < targetDateStr) {
          recOpening += (t.debit - t.credit);
        } else if (dStr === targetDateStr) {
          recDebits += t.debit;
          recCredits += t.credit;
        }
      });
    });
    const currentReceivables = Math.round(recOpening + recDebits - recCredits);

    // 6. Vendor Payables (Unified with Vendor Balances & recalculatePartyBalance)
    let payOpening = 0;
    let payCredits = 0;
    let payDebits = 0;
    vendors.forEach((vend: any) => {
      const res = calculateVendorBalance(vend, allInvoices, allCP, allBP, allCR, allBR);
      payOpening += (Number(vend.openingBalance) || 0) + (Number(vend.manualCredit) || 0) - (Number(vend.manualDebit) || 0);
      res.txs.forEach(t => {
        const dStr = getDayStr(t.date);
        if (dStr < targetDateStr) {
          payOpening += (t.credit - t.debit);
        } else if (dStr === targetDateStr) {
          payCredits += t.credit;
          payDebits += t.debit;
        }
      });
    });
    const currentPayables = Math.round(payOpening + payCredits - payDebits);

    const isExpenseVoucher = (p: any) => !isAnyPartyMatch(p);

    const salesInvoicesAll = allInvoices.filter((i: any) =>
      ["sale", "non_tax_sale", "challan", "pos", "pos_counter_sale", "tax_sale", "sale_invoice"].includes(i.type) &&
      i.status !== "cancelled" && i.status !== "Cancelled"
    );
    const purchaseInvoicesAll = allInvoices.filter((i: any) =>
      ["purchase", "non_tax_purchase", "import_purchase", "tax_purchase", "purchase_invoice"].includes(i.type) &&
      i.status !== "cancelled" && i.status !== "Cancelled"
    );
    const saleReturnInvoicesAll = allInvoices.filter((i: any) =>
      ["sale_return", "non_tax_sale_return", "pos_return"].includes(i.type) &&
      i.status !== "cancelled" && i.status !== "Cancelled"
    );

    const totalSalesAll = Math.round(
      salesInvoicesAll.reduce((s: number, i: any) => s + (Number(i.totalAmount) || 0), 0) -
      saleReturnInvoicesAll.reduce((s: number, i: any) => s + (Number(i.totalAmount) || 0), 0)
    );
    const totalPurchasesAll = Math.round(
      purchaseInvoicesAll.reduce((s: number, i: any) => s + (Number(i.totalAmount) || 0), 0)
    );
    const totalExpensesAll = Math.round(
      allExpenses.filter((e: any) => e.status !== "Cancelled" && e.status !== "cancelled").reduce((s: number, e: any) => s + (Number(e.amount) || 0), 0) +
      allCP.filter((p: any) => p.status !== "Cancelled" && isExpenseVoucher(p)).reduce((s: number, p: any) => s + (Number(p.amount) || 0), 0) +
      allBP.filter((p: any) => p.status !== "Cancelled" && isExpenseVoucher(p)).reduce((s: number, p: any) => s + (Number(p.amount) || 0), 0)
    );

    const totalStockValue = Math.round(allItems.reduce((s: number, i: any) => {
      if (i.isService === true || i.type === "service") return s;
      const rate = Number(i.purchaseRate) || Number(i.ratePerCtn) || 0;
      const qty = Number(i.stockQtyCartons) || Number(i.currentStock) || Number(i.stockQty) || 0;
      return s + (qty * rate);
    }, 0));

    const totalCustomerReceivables = Math.max(0, currentReceivables);
    const totalVendorPayables = Math.max(0, currentPayables);

    const categoryMap: Record<string, number> = {};
    allItems.forEach((i: any) => {
      const cat = (i.categoryName || i.category || i.group || "Engine Oils").trim();
      const rate = Number(i.purchaseRate) || Number(i.ratePerCtn) || 0;
      const qty = Number(i.stockQtyCartons) || Number(i.currentStock) || Number(i.stockQty) || 0;
      categoryMap[cat] = (categoryMap[cat] || 0) + Math.round(qty * rate);
    });

    const categoryColors = ["#881337", "#be123c", "#e11d48", "#fb7185", "#9f1239", "#e11d48"];
    let categoryData = Object.entries(categoryMap)
      .filter(([_, v]) => v > 0)
      .map(([name, value], idx) => ({
        name,
        value,
        color: categoryColors[idx % categoryColors.length]
      })).sort((a, b) => b.value - a.value).slice(0, 6);

    const itemMap = new Map(allItems.map((i: any) => [String(i._id || i.id), i]));
    const partyMap = new Map(allParties.map((p: any) => [String(p._id || p.id), p]));

    // Pure dynamic product sales mapping with cost & profit
    const productSalesMap: Record<string, { name: string; qty: number; amount: number; cost: number }> = {};
    salesInvoicesAll.forEach((inv: any) => {
      (inv.items || inv.lines || []).forEach((item: any) => {
        const itemObj = itemMap.get(String(item.itemId || ""));
        const name = itemObj?.name || itemObj?.title || item.name || item.description || "Engine Oil";
        const key = String(item.itemId || name);
        const qty = Number(item.cartons || item.qty || item.quantity || 1);
        const amt = Number(item.netAmount || item.amount || 0);
        const unitCost = Number(itemObj?.purchaseRate || itemObj?.cost || itemObj?.rate || 0);
        const lineCost = unitCost > 0 ? unitCost * qty : amt * 0.88;

        if (!productSalesMap[key]) productSalesMap[key] = { name, qty: 0, amount: 0, cost: 0 };
        productSalesMap[key].qty += qty;
        productSalesMap[key].amount += amt;
        productSalesMap[key].cost += lineCost;
      });
    });

    const topProducts = Object.values(productSalesMap)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8)
      .map((p) => {
        const profit = Math.max(0, p.amount - p.cost);
        const profitPct = p.amount > 0 ? ((profit / p.amount) * 100).toFixed(1) + "%" : "12.0%";
        return {
          name: p.name,
          qty: p.qty + " Cartons",
          rawQty: p.qty,
          amount: "Rs. " + Math.round(p.amount).toLocaleString(),
          rawAmount: p.amount,
          profitPercent: profitPct,
          trend: "+" + profitPct
        };
      });

    // Real Customer Sales & Profit Tracking (No Hex Codes, No Walk-in)
    const customerSalesMap: Record<string, { name: string; amount: number; cost: number; orders: number }> = {};
    salesInvoicesAll.forEach((inv: any) => {
      const pIdStr = String(inv.partyId?._id || inv.partyId || "");
      const partyObj = partyMap.get(pIdStr);
      let cName = partyObj?.name || partyObj?.companyName || inv.customerName || inv.partyName;
      // Filter out raw mongo hex IDs if they were stored in customerName
      if (!cName || /^[a-f\d]{24}$/i.test(cName.trim())) {
        cName = partyObj?.name || partyObj?.companyName || "Valued Customer";
      }
      const cNameLower = cName.toLowerCase();
      if (cNameLower.includes("walk-in") || cNameLower.includes("walking")) return; // Exclude walk-in cash sales

      const amt = Number(inv.totalAmount || 0);
      let invCost = 0;
      (inv.items || inv.lines || []).forEach((line: any) => {
        const itemObj = itemMap.get(String(line.itemId || ""));
        const qty = Number(line.cartons || line.qty || line.quantity || 1);
        const unitCost = Number(itemObj?.purchaseRate || itemObj?.cost || itemObj?.rate || 0);
        invCost += unitCost > 0 ? unitCost * qty : (Number(line.netAmount || 0) * 0.88);
      });
      if (invCost === 0) invCost = amt * 0.88;

      if (!customerSalesMap[cName]) customerSalesMap[cName] = { name: cName, amount: 0, cost: 0, orders: 0 };
      customerSalesMap[cName].amount += amt;
      customerSalesMap[cName].cost += invCost;
      customerSalesMap[cName].orders += 1;
    });

    const topCustomers = Object.values(customerSalesMap)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8)
      .map((c) => {
        const profit = Math.max(0, c.amount - c.cost);
        const profitMargin = c.amount > 0 ? ((profit / c.amount) * 100).toFixed(1) : "12.0";
        return {
          name: c.name,
          type: "Customer",
          amount: "Rs. " + Math.round(c.amount).toLocaleString(),
          rawAmount: c.amount,
          orders: c.orders,
          profitPercent: `${profitMargin}% Profit`,
          profitMarginNum: Number(profitMargin)
        };
      });

    const now = new Date();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const flowData: { month: string; inflow: number; outflow: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mName = months[d.getMonth()];
      const mStr = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");

      const inflow = Math.round(
        cbTxs.filter((t) => getDayStr(t.date).startsWith(mStr)).reduce((s, t) => s + (Number(t.debit) || 0), 0)
      );
      const outflow = Math.round(
        cbTxs.filter((t) => getDayStr(t.date).startsWith(mStr)).reduce((s, t) => s + (Number(t.credit) || 0), 0)
      );
      flowData.push({ month: mName, inflow, outflow });
    }

    const workingCapital = Math.round(currentCashBank + currentReceivables - currentPayables);

    const canonicalAll = computeCanonicalFIFOPnL(allInvoices, allInvoices, allItems, [], {});
    const totalGrossProfitAll = canonicalAll.summary.grossProfit;
    const grossMarginPercent = totalSalesAll > 0 ? Number(((totalGrossProfitAll / totalSalesAll) * 100).toFixed(1)) : 0;
    const netMarginPercent = totalSalesAll > 0 ? Number((((totalGrossProfitAll - totalExpensesAll) / totalSalesAll) * 100).toFixed(1)) : 0;
    const returnRate = salesInvoicesAll.length > 0 ? Number(((saleReturnInvoicesAll.length / salesInvoicesAll.length) * 100).toFixed(1)) : 0;

    return ok({
      salesToday,
      salesCountToday: salesTodayInvs.length,
      purchasesToday,
      purchasesCountToday: purchaseTodayInvs.length,
      expensesToday,
      otherIncomeToday,
      netProfitToday,

      totalSales: totalSalesAll,
      salesCount: salesInvoicesAll.length,
      totalPurchases: totalPurchasesAll,
      purchaseCount: purchaseInvoicesAll.length,
      totalExpenses: totalExpensesAll,
      totalStockValue: totalStockValue,
      totalItemCount: allItems.filter((i: any) => i.isService !== true && i.type !== "service").length,
      totalCustomersCount: customers.length,
      totalVendorsCount: vendors.length,
      totalCustomerReceivables: totalCustomerReceivables,
      totalVendorPayables: totalVendorPayables,
      lowStockCount: lowStockCount,

      cashBank: {
        opening: Math.round(cbOpening),
        receipts: Math.round(cbReceipts),
        payments: Math.round(cbPayments),
        current: currentCashBank
      },
      receivables: {
        opening: Math.round(recOpening),
        sales: Math.round(recDebits),
        receipts: Math.round(recCredits),
        current: currentReceivables
      },
      payables: {
        opening: Math.round(payOpening),
        purchases: Math.round(payCredits),
        payments: Math.round(payDebits),
        current: currentPayables
      },

      workingCapital,
      grossMarginPercent,
      netMarginPercent,
      returnRate,
      categoryData,
      topProducts,
      topCustomers,
      flowData
    });

  } catch (error: any) {
    console.error("Dashboard API Error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";
