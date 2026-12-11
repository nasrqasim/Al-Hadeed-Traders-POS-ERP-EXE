import { ok } from "@/lib/api";
import { getAllItems } from "@/lib/firestore/itemsRepository";
import { getAllParties } from "@/lib/firestore/partiesRepository";
import { getAllInvoices } from "@/lib/firestore/invoicesRepository";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [items, parties, invoices] = await Promise.all([
      getAllItems().catch(() => []),
      getAllParties().catch(() => []),
      getAllInvoices().catch(() => [])
    ]);

    const isServiceItem = (item: any) => {
      if (!item) return false;
      if (item.isService === true || item.type === "service") return true;
      const name = String(item.name || item.title || item.itemName || "").toLowerCase();
      const code = String(item.code || item.itemCode || "");
      const cat = String(item.category || item.categoryName || "").toLowerCase();
      return code.startsWith("701") || code.startsWith("702") || cat.includes("service") || cat.includes("wash") || name.includes("wash service") || name.startsWith("wash ");
    };

    const physicalItems = items.filter((i: any) => !isServiceItem(i));

    // 1. ALERTS: Out of Stock, Low Stock, Credit Exceeded
    const outOfStockItems = physicalItems.filter((i: any) => {
      const qty = Number(i.stockQtyCartons) ?? Number(i.currentStock) ?? Number(i.stockQty) ?? 0;
      return qty <= 0;
    }).slice(0, 8);

    const lowStockItems = physicalItems.filter((i: any) => {
      const qty = Number(i.stockQtyCartons) ?? Number(i.currentStock) ?? Number(i.stockQty) ?? 0;
      const reorder = Number(i.reorderLevel) || 5;
      return qty > 0 && qty <= reorder;
    }).slice(0, 8);

    const highDueCustomers = parties.filter((p: any) => {
      if (p.type !== "Customer") return false;
      const n = (p.name || p.companyName || "").toLowerCase();
      if (n.includes("walk-in") || n.includes("walking")) return false;
      const bal = Number(p.balance) || 0;
      const limit = Number(p.creditLimit) || 0;
      return bal > 0 && (limit > 0 ? bal >= limit : bal >= 50000);
    }).slice(0, 6);

    const alerts = [
      ...outOfStockItems.map((i: any) => ({
        id: `oos_${i._id || i.id}`,
        title: `⚠️ Out of Stock: ${i.name || i.title || "Engine Oil"}`,
        type: "Out of Stock",
        priority: "CRITICAL",
        description: `Dukan par yeh item bilkul khatam ho chuka hai (0 Cartons). Foran reorder karein taake customer khali na jaye.`,
        actionLabel: "Reorder Stock",
        actionHref: "/purchases/purchase-invoice"
      })),
      ...lowStockItems.map((i: any) => ({
        id: `low_${i._id || i.id}`,
        title: `Low Stock Warning: ${i.name || i.title}`,
        type: "Low Stock",
        priority: "HIGH",
        description: `Mojooda stock sirf ${Number(i.stockQtyCartons) || Number(i.stockQty) || 0} cartons reh gaya hai (Reorder point: ${i.reorderLevel || 5}).`,
        actionLabel: "Order Items",
        actionHref: "/purchases/purchase-invoice"
      })),
      ...highDueCustomers.map((c: any) => ({
        id: `due_${c._id || c.id}`,
        title: `High Udhaar Alert: ${c.name || c.companyName}`,
        type: "Credit Limit",
        priority: "HIGH",
        description: `Customer ka outstanding balance Rs. ${Math.round(c.balance).toLocaleString()} ho chuka hai. Mazeed udhaar rokein ya recovery karein.`,
        actionLabel: "Open Khata",
        actionHref: `/maintain/customer-balances?customerId=${c._id || c.id}`
      }))
    ];

    // 2. ACTIONS: Daily recovery and supplier payment reminders
    const topVendorsToPay = parties.filter((p: any) => {
      if (p.type !== "Vendor") return false;
      return (Number(p.balance) || 0) > 0;
    }).sort((a: any, b: any) => (Number(b.balance) || 0) - (Number(a.balance) || 0)).slice(0, 5);

    const topCustomersToRecover = parties.filter((p: any) => {
      if (p.type !== "Customer") return false;
      const n = (p.name || p.companyName || "").toLowerCase();
      if (n.includes("walk-in") || n.includes("walking")) return false;
      return (Number(p.balance) || 0) > 0;
    }).sort((a: any, b: any) => (Number(b.balance) || 0) - (Number(a.balance) || 0)).slice(0, 5);

    const actions = [
      ...topCustomersToRecover.map((c: any) => ({
        id: `act_rec_${c._id || c.id}`,
        title: `Udhaar Recovery: ${c.name || c.companyName}`,
        type: "Receivable Recovery",
        priority: "URGENT",
        description: `Customer se Rs. ${Math.round(c.balance).toLocaleString()} ki recovery karni hai. Phone: ${c.phone || "N/A"}.`,
        target: `Rs. ${Math.round(c.balance).toLocaleString()}`,
        date: "Today",
        actionHref: `/receipts/cash-receipt?partyId=${c._id || c.id}`
      })),
      ...topVendorsToPay.map((v: any) => ({
        id: `act_pay_${v._id || v.id}`,
        title: `Supplier Payment: ${v.name || v.companyName}`,
        type: "Vendor Payment",
        priority: "SCHEDULED",
        description: `Supplier ko booking/purani kharidari ke Rs. ${Math.round(v.balance).toLocaleString()} ada karne hain.`,
        target: `Rs. ${Math.round(v.balance).toLocaleString()}`,
        date: "Today",
        actionHref: `/payments/cash-payment?vendorId=${v._id || v.id}`
      }))
    ];

    // 3. INSIGHTS: Performance, margins, lowest selling engine oils
    const productSalesCount: Record<string, { name: string; qtySold: number; revenue: number }> = {};
    for (const inv of invoices) {
      if (["sale", "pos", "tax_sale", "non_tax_sale"].includes(inv.type) && inv.status !== "cancelled") {
        for (const line of (inv.lines || inv.items || [])) {
          const k = String(line.itemId || line.name || "item");
          if (!productSalesCount[k]) {
            productSalesCount[k] = { name: line.name || line.description || "Engine Oil", qtySold: 0, revenue: 0 };
          }
          productSalesCount[k].qtySold += Number(line.cartons || line.qty || 1);
          productSalesCount[k].revenue += Number(line.netAmount || 0);
        }
      }
    }

    const slowMovingItems = items.filter((i: any) => {
      const sold = productSalesCount[String(i._id || i.id)]?.qtySold || 0;
      const stock = Number(i.stockQtyCartons) || Number(i.stockQty) || 0;
      return stock > 5 && sold <= 1;
    }).slice(0, 4);

    const highMarginItems = items.filter((i: any) => {
      const cost = Number(i.purchaseRate) || Number(i.cost) || 0;
      const sale = Number(i.retailRate) || Number(i.rate) || 0;
      return cost > 0 && sale > cost && ((sale - cost) / sale) >= 0.15;
    }).slice(0, 4);

    const insights = [
      ...slowMovingItems.map((i: any) => ({
        id: `slow_${i._id || i.id}`,
        title: `Kam Bikne Wala Maal (Slow Moving): ${i.name || i.title}`,
        type: "Slow Moving Item",
        priority: "MEDIUM",
        description: `Yeh engine oil dukaan par mojood hai (${Number(i.stockQtyCartons) || 0} cartons) lekin iski sale bohat kam hai. Is par discount ya scheme de kar stock clear karein.`,
        goal: "Stock Turnover Behtar Karein",
        date: "Live Insight"
      })),
      ...highMarginItems.map((i: any) => {
        const cost = Number(i.purchaseRate) || Number(i.cost) || 0;
        const sale = Number(i.retailRate) || Number(i.rate) || 0;
        const marginPct = (((sale - cost) / sale) * 100).toFixed(0);
        return {
          id: `margin_${i._id || i.id}`,
          title: `Ziyada Munafa (High Margin Item): ${i.name || i.title}`,
          type: "High Margin",
          priority: "OPPORTUNITY",
          description: `Is item par takreeban ${marginPct}% ka khalis retail margin mil raha hai. Salesmen ko iski sale barhane ki hidayat dein.`,
          goal: "Munafa Maximization",
          date: "Live Insight"
        };
      })
    ];

    // 4. APPROVALS: Invoices requiring admin sign-off (high discount, special credit)
    const pendingApprovals = invoices.filter((inv: any) => {
      const discount = Number(inv.discountAmount) || 0;
      const total = Number(inv.totalAmount) || 0;
      const isHighDiscount = total > 0 && (discount / (total + discount)) > 0.05;
      const isCreditOver50k = inv.isOnCredit && total >= 50000;
      return (isHighDiscount || isCreditOver50k) && inv.status !== "approved" && inv.status !== "Cancelled";
    }).slice(0, 6).map((inv: any) => ({
      id: `app_${inv._id || inv.id || inv.invoiceNo}`,
      title: `Special Credit / Discount Approval: Invoice #${inv.invoiceNo || "INV"}`,
      type: "Discount / Credit Check",
      priority: "REQUIRES APPROVAL",
      description: `Party: ${inv.customerName || inv.partyName || "Customer"} | Total Bill: Rs. ${Math.round(inv.totalAmount).toLocaleString()} | Discount: Rs. ${Number(inv.discountAmount || 0).toLocaleString()}`,
      amount: `Rs. ${Math.round(inv.totalAmount).toLocaleString()}`,
      date: inv.date?.slice(0, 10) || "Recent"
    }));

    return ok({
      alerts,
      actions,
      insights,
      approvals: pendingApprovals
    });
  } catch (e: any) {
    return ok({ alerts: [], actions: [], insights: [], approvals: [] });
  }
}
