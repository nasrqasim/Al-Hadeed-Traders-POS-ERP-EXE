import { ok } from "@/lib/api";
import { getDocuments } from "@/lib/firestore/genericRepository";
import { getAllItems } from "@/lib/firestore/itemsRepository";
import { getAllParties } from "@/lib/firestore/partiesRepository";
import { getAllInvoices } from "@/lib/firestore/invoicesRepository";
import { getAllCashPayments, getAllBankPayments, getAllCashReceipts, getAllBankReceipts } from "@/lib/firestore/paymentsRepository";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const dateStr = searchParams.get("date") || searchParams.get("toDate") || new Date().toISOString().slice(0, 10);
    const fromDateStr = searchParams.get("fromDate");

    const targetDate = dateStr ? new Date(dateStr).setHours(23, 59, 59, 999) : Date.now();
    const fromDate = fromDateStr ? new Date(fromDateStr).setHours(0, 0, 0, 0) : 0;
    const todayStr = new Date().toISOString().slice(0, 10);

    const [items, parties, invoices, cp, bp, cr, br, accounts] = await Promise.all([
      getAllItems().catch(() => []),
      getAllParties().catch(() => []),
      getAllInvoices().catch(() => []),
      getAllCashPayments().catch(() => []),
      getAllBankPayments().catch(() => []),
      getAllCashReceipts().catch(() => []),
      getAllBankReceipts().catch(() => []),
      getDocuments("accounts").catch(() => [])
    ]);

    // 1. Total Stock Value (Maliyat)
    let stockValue = 0;
    let itemCount = 0;
    for (const item of items) {
      const qty = Number(item.stockQtyCartons) || Number(item.currentStock) || Number(item.stockQty) || 0;
      const rate = Number(item.purchaseRate) || Number(item.rate) || Number(item.cost) || 0;
      if (qty > 0 && rate > 0) {
        stockValue += qty * rate;
      }
      itemCount++;
    }

    // 2. Receivables (Market Lena) & Payables (Parties Dena)
    const customers = parties.filter((p: any) => p.type === "Customer");
    const vendors = parties.filter((p: any) => p.type === "Vendor");

    let totalReceivables = 0;
    for (const c of customers) {
      const n = (c.name || c.companyName || "").toLowerCase();
      if (n.includes("walk-in") || n.includes("walking")) continue;
      const bal = Number(c.balance) || Number(c.currentBalance) || Number(c.openingBalance) || 0;
      if (bal > 0) totalReceivables += bal;
    }

    let totalPayables = 0;
    for (const v of vendors) {
      const bal = Number(v.balance) || Number(v.currentBalance) || Number(v.openingBalance) || 0;
      if (bal > 0) totalPayables += bal;
    }

    // 3. Daily Sales, Expenses, and Net Profit
    let dailySales = 0;
    let dailyCost = 0;
    for (const inv of invoices) {
      const d = (inv.date || inv.createdAt || "").slice(0, 10);
      if (d === todayStr && inv.status !== "cancelled" && inv.status !== "Cancelled") {
        if (["sale", "pos", "tax_sale", "non_tax_sale"].includes(inv.type)) {
          dailySales += Number(inv.totalAmount) || 0;
        } else if (["sale_return", "non_tax_sale_return"].includes(inv.type)) {
          dailySales -= Number(inv.totalAmount) || 0;
        }
      }
    }

    let dailyExpenses = 0;
    for (const p of cp) {
      const d = (p.date || p.createdAt || "").slice(0, 10);
      if (d === todayStr && p.status !== "Cancelled" && (p.paymentType === "expense" || !p.partyId)) {
        dailyExpenses += Number(p.amount) || 0;
      }
    }
    for (const p of bp) {
      const d = (p.date || p.createdAt || "").slice(0, 10);
      if (d === todayStr && p.status !== "Cancelled" && (p.paymentType === "expense" || !p.partyId)) {
        dailyExpenses += Number(p.amount) || 0;
      }
    }

    // Estimated retail profit margin (~8-12% average in lube/oil agency if item costs not fully line-mapped)
    const dailyGrossProfit = Math.max(0, dailySales * 0.12);
    const dailyNetProfit = dailyGrossProfit - dailyExpenses;

    // Working Capital: Stock + Receivables - Payables
    const workingCapital = stockValue + totalReceivables - totalPayables;

    return ok({
      metrics: [
        { name: "Stock Value", value: "Rs. " + Math.round(stockValue).toLocaleString(), target: "Asset", status: "Good" },
        { name: "Receivables (Lena)", value: "Rs. " + Math.round(totalReceivables).toLocaleString(), target: "Market", status: totalReceivables > 0 ? "Good" : "Normal" },
        { name: "Payables (Dena)", value: "Rs. " + Math.round(totalPayables).toLocaleString(), target: "Suppliers", status: totalPayables > 0 ? "Warning" : "Good" },
        { name: "Daily Sales", value: "Rs. " + Math.round(dailySales).toLocaleString(), target: "Today", status: "Good" },
        { name: "Daily Net Profit", value: "Rs. " + Math.round(dailyNetProfit).toLocaleString(), target: "Today", status: dailyNetProfit >= 0 ? "Good" : "Warning" },
      ],
      raw: {
        stockValue,
        itemCount,
        totalReceivables,
        totalPayables,
        dailySales,
        dailyExpenses,
        dailyNetProfit,
        workingCapital
      }
    });
  } catch (e: any) {
    return ok({
      metrics: [],
      raw: { stockValue: 0, totalReceivables: 0, totalPayables: 0, dailySales: 0, dailyNetProfit: 0 }
    });
  }
}
