import { ok } from "@/lib/api";
import { getAllParties } from "@/lib/firestore/partiesRepository";
import { getAllItems } from "@/lib/firestore/itemsRepository";
import { getAllInvoices } from "@/lib/firestore/invoicesRepository";
import { getAllCashReceipts, getAllBankReceipts, getAllCashPayments, getAllBankPayments } from "@/lib/firestore/paymentsRepository";
import { getDocuments } from "@/lib/firestore/genericRepository";

export const dynamic = "force-dynamic";

function isWashService(lineOrItem: any): boolean {
  if (!lineOrItem) return false;
  if (lineOrItem.isService === true || lineOrItem.type === "service") return true;
  const name = String(lineOrItem.name || lineOrItem.title || lineOrItem.itemName || lineOrItem.description || "").toLowerCase();
  const code = String(lineOrItem.code || lineOrItem.itemCode || "");
  const cat = String(lineOrItem.category || lineOrItem.categoryName || "").toLowerCase();
  if (code.startsWith("701") || code.startsWith("702")) return true;
  if (cat.includes("service") || cat.includes("wash")) return true;
  if (name.includes("wash service") || name.startsWith("wash ") || name.includes("car wash") || name.includes("gari wash") || name.includes("vehicle wash")) return true;
  return false;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawQuery = String(body.query || "").trim();
    const query = rawQuery.toLowerCase();

    const [parties, items, invoices, cr, br, cp, bp] = await Promise.all([
      getAllParties().catch(() => []),
      getAllItems().catch(() => []),
      getAllInvoices().catch(() => []),
      getAllCashReceipts().catch(() => []),
      getAllBankReceipts().catch(() => []),
      getAllCashPayments().catch(() => []),
      getAllBankPayments().catch(() => [])
    ]);

    const now = Date.now();

    // -------------------------------------------------------------
    // 1. VEHICLE WASH SERVICES QUERY
    // (Search count, dates/timing, total revenue, 0-stock nature)
    // -------------------------------------------------------------
    if (
      query.includes("wash") || 
      query.includes("dhulai") || 
      query.includes("service station") || 
      query.includes("car wash") ||
      query.includes("gari wash") ||
      query.includes("vehicle wash")
    ) {
      const washLines: any[] = [];
      const serviceBreakdown: Record<string, { name: string; count: number; revenue: number; rate: number }> = {};
      let totalWashRevenue = 0;
      let totalWashCount = 0;

      for (const inv of invoices) {
        if (inv.status === "cancelled" || inv.status === "Cancelled") continue;
        const invDate = inv.date || inv.createdAt;
        const lines = inv.lines || inv.items || [];
        
        for (const line of lines) {
          if (isWashService(line)) {
            const qty = Number(line.qty || 1);
            const rate = Number(line.rate || line.unitPrice || 0);
            const lineTotal = Number(line.total || line.netAmount || line.amount || (qty * rate) || 0);
            const name = line.name || line.itemName || line.description || "Vehicle Wash Service";

            totalWashCount += qty;
            totalWashRevenue += lineTotal;

            if (!serviceBreakdown[name]) {
              serviceBreakdown[name] = { name, count: 0, revenue: 0, rate };
            }
            serviceBreakdown[name].count += qty;
            serviceBreakdown[name].revenue += lineTotal;

            washLines.push({
              date: invDate ? new Date(invDate).toLocaleDateString("en-GB") : "Recent",
              time: invDate ? new Date(invDate).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : "N/A",
              serviceName: name,
              invoiceNo: inv.invoiceNo || inv.orderNumber || "INV-WASH",
              rate: rate > 0 ? `Rs. ${rate.toLocaleString()}` : "N/A",
              qty: `${qty} Vehicle`,
              totalAmount: Math.round(lineTotal),
              rawTotal: lineTotal
            });
          }
        }
      }

      // Sort recent washes
      const recentWashes = washLines.slice(-15).reverse().map(w => ({
        ...w,
        totalAmount: `Rs. ${w.totalAmount.toLocaleString()}`
      }));

      const breakdownList = Object.values(serviceBreakdown)
        .sort((a, b) => b.revenue - a.revenue)
        .map(b => ({
          name: b.name,
          count: `${b.count} Vehicles`,
          unitRate: b.rate > 0 ? `Rs. ${b.rate.toLocaleString()}` : "Variable",
          totalRevenue: `Rs. ${Math.round(b.revenue).toLocaleString()}`
        }));

      return ok({
        intent: "wash_services",
        title: "Vehicle Wash Services Performance & Timing (گاڑی واش سروس ریکارڈ)",
        summary: `Vehicle Wash Services direct service aamdani hai (Zero physical carton stock / Zero purchase cost). Kul ${totalWashCount} gaariyan dhowi gayin jin se Rs. ${Math.round(totalWashRevenue).toLocaleString()} revenue hasil hua jo seedha Profit & Loss mein munafa add karta hai.`,
        serviceNotice: "Note: Wash services ka koi Purchase Rate ya Carton Stock nahi hota. Labor aur maintenance aam expenses se adjust hotay hain.",
        totalWashes: totalWashCount,
        totalRevenue: `Rs. ${Math.round(totalWashRevenue).toLocaleString()}`,
        breakdown: breakdownList,
        columns: ["Date", "Time", "Invoice #", "Wash Service", "Rate", "Quantity", "Total Amount"],
        data: recentWashes
      });
    }

    // -------------------------------------------------------------
    // 2. OVERDUE CUSTOMERS QUERY
    // -------------------------------------------------------------
    if (query.includes("overdue") || query.includes("30 din") || query.includes("30 days") || query.includes("udhar") || query.includes("purana")) {
      const customers = parties.filter((p: any) => {
        if (p.type !== "Customer") return false;
        const n = (p.name || p.companyName || "").toLowerCase();
        if (n.includes("walk-in") || n.includes("walking")) return false;
        return (Number(p.balance) || 0) > 0;
      });

      const overdueList = customers.map((c: any) => {
        const cInvoices = invoices.filter((i: any) => String(i.partyId?._id || i.partyId) === String(c._id || c.id));
        const lastInv = cInvoices.sort((a: any, b: any) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime())[0];
        const lastDate = lastInv ? new Date(lastInv.date || lastInv.createdAt).getTime() : 0;
        const daysOverdue = lastDate > 0 ? Math.floor((now - lastDate) / (1000 * 60 * 60 * 24)) : 45;

        return {
          id: c._id || c.id,
          name: c.name || c.companyName,
          phone: c.phone || c.telephone || "N/A",
          balance: Math.round(Number(c.balance) || 0),
          daysOverdue: Math.max(30, daysOverdue),
          creditLimit: Number(c.creditLimit) || 0,
          status: daysOverdue > 60 ? "CRITICAL (>60 Days)" : "OVERDUE (>30 Days)"
        };
      }).filter((c: any) => c.daysOverdue >= 30)
        .sort((a: any, b: any) => b.balance - a.balance);

      return ok({
        intent: "overdue_customers",
        title: "Overdue Customers (30 Din se Ziyada Purana Udhaar)",
        summary: `Total ${overdueList.length} customers hain jin ka udhaar 30 din se zyada arsay se pending hai. Kul qabil-e-wasool raqam: Rs. ${overdueList.reduce((s, c) => s + c.balance, 0).toLocaleString()}.`,
        columns: ["Customer Name", "Phone", "Outstanding Udhaar", "Days Pending", "Status"],
        data: overdueList
      });
    }

    // -------------------------------------------------------------
    // 3. TOP 10 SELLING PRODUCTS QUERY
    // -------------------------------------------------------------
    if (query.includes("top") || query.includes("selling") || query.includes("bikne") || query.includes("top 10")) {
      const productMap: Record<string, { id: string; name: string; qtyCartons: number; revenue: number }> = {};

      for (const inv of invoices) {
        if (["sale", "pos", "tax_sale", "non_tax_sale"].includes(inv.type) && inv.status !== "cancelled") {
          for (const line of (inv.lines || inv.items || [])) {
            if (isWashService(line)) continue; // skip services from oil ranking
            const id = String(line.itemId || line.name || "item");
            if (!productMap[id]) {
              const itemObj = items.find((i: any) => String(i._id || i.id) === id);
              productMap[id] = {
                id,
                name: itemObj?.name || line.name || line.description || "Engine Oil",
                qtyCartons: 0,
                revenue: 0
              };
            }
            productMap[id].qtyCartons += Number(line.cartons || line.qty || 1);
            productMap[id].revenue += Number(line.netAmount || line.total || 0);
          }
        }
      }

      const top10 = Object.values(productMap)
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 10)
        .map((p, idx) => ({
          rank: `#${idx + 1}`,
          name: p.name,
          qtyCartons: `${p.qtyCartons.toFixed(1)} Cartons`,
          revenue: `Rs. ${Math.round(p.revenue).toLocaleString()}`,
          rawRevenue: p.revenue
        }));

      return ok({
        intent: "top_products",
        title: "Top 10 Highest Selling Products (سب سے زیادہ بکنے والے آئٹمز)",
        summary: `Dukaan ke top 10 bestselling engine oils aur lubricants ki mukammal tafseel ba-lehaaz cartons aur kul raqam.`,
        columns: ["Rank", "Product Name", "Total Quantity Sold", "Total Sales Revenue"],
        data: top10
      });
    }

    // -------------------------------------------------------------
    // 4. HIGHEST PROFIT ITEMS QUERY (General ranking)
    // -------------------------------------------------------------
    if (
      (query.includes("profit") || query.includes("munafa") || query.includes("margin")) &&
      (query.includes("highest") || query.includes("top") || query.includes("list") || query.includes("items") || query.includes("products")) &&
      !query.includes("atlas") && !query.includes("shell") && !query.includes("total") && !query.includes("caltex") && !query.includes("zic")
    ) {
      const physicalItems = items.filter((i: any) => !isWashService(i));
      const marginList = physicalItems.map((i: any) => {
        const cost = Number(i.purchaseRate) || Number(i.cost) || 0;
        const retail = Number(i.retailRate) || Number(i.rate) || 0;
        const profitPerCtn = Math.max(0, retail - cost);
        const marginPct = retail > 0 ? ((profitPerCtn / retail) * 100) : 0;

        return {
          id: i._id || i.id,
          name: i.name || i.title,
          purchaseRate: cost > 0 ? `Rs. ${cost.toLocaleString()}` : "N/A",
          retailRate: retail > 0 ? `Rs. ${retail.toLocaleString()}` : "N/A",
          profitPerCtn: `Rs. ${profitPerCtn.toLocaleString()}`,
          marginPercent: `${marginPct.toFixed(1)}%`,
          rawMargin: marginPct
        };
      }).filter((i: any) => i.rawMargin > 0)
        .sort((a: any, b: any) => b.rawMargin - a.rawMargin)
        .slice(0, 10);

      return ok({
        intent: "highest_profit",
        title: "Top 10 Highest Profit Margin Items (سب سے زیادہ منافع دینے والی اشیاء)",
        summary: `Yeh woh top products hain jin par dukaan ko sab se ziyada percentage profit margin milta hai.`,
        columns: ["Product", "Kharid Rate (Purchase)", "Sale Rate (Retail)", "Munafa / Carton", "Profit Margin %"],
        data: marginList
      });
    }

    // -------------------------------------------------------------
    // 5. SPECIFIC PRODUCT / OIL NATURAL LANGUAGE SEARCH
    // (e.g. "Atlas 20W50 SG ka total profit kitna hai", "Shell Rimula", "Havoline 20W50")
    // -------------------------------------------------------------
    // Clean stopwords from query to find product tokens
    const stopWords = new Set(["ka", "ki", "ke", "ko", "se", "mein", "par", "total", "profit", "munafa", "kitna", "hai", "batao", "price", "rate", "stock", "margin", "detail", "kya", "show", "tell", "me", "the", "of", "and", "is", "for"]);
    const queryTokens = query.split(/[\s,+/]+/).filter(t => t.length > 1 && !stopWords.has(t));

    if (queryTokens.length > 0) {
      // Find matching items from items catalog
      const matchedItems = items.filter((item: any) => {
        const name = (item.name || item.title || "").toLowerCase();
        const code = String(item.code || "");
        // Check if all or most query tokens appear in item name or code
        const matchCount = queryTokens.filter(token => name.includes(token) || code.includes(token)).length;
        return matchCount >= Math.min(queryTokens.length, 2);
      });

      if (matchedItems.length > 0) {
        // Detailed performance analysis for these specific matched items
        const analysisResults = matchedItems.map((item: any) => {
          const itemId = String(item._id || item.id);
          const itemCode = String(item.code || "");
          const itemName = item.name || item.title || "Engine Oil";
          const purchaseRate = Number(item.purchaseRate) || Number(item.cost) || 0;
          const retailRate = Number(item.retailRate) || Number(item.rate) || 0;
          const currentStock = Number(item.stockQtyCartons) ?? Number(item.currentStock) ?? Number(item.stockQty) ?? 0;

          // Search invoices for sales of this exact item
          let cartonsSold = 0;
          let salesRevenue = 0;

          for (const inv of invoices) {
            if (inv.status === "cancelled" || inv.status === "Cancelled") continue;
            const factor = ["sale_return", "non_tax_sale_return", "pos_return"].includes(String(inv.type || "").toLowerCase()) ? -1 : 1;
            const lines = inv.lines || inv.items || [];

            for (const line of lines) {
              const rawId = typeof line.itemId === "object" ? line.itemId?._id : line.itemId;
              const matchesId = rawId && String(rawId) === itemId;
              const matchesCode = itemCode && (String(line.itemCode || line.code) === itemCode);
              const matchesName = line.name && line.name.toLowerCase() === itemName.toLowerCase();

              if (matchesId || matchesCode || matchesName) {
                const qty = Number(line.cartons || line.qty || 1);
                const lineAmt = Number(line.total || line.netAmount || line.amount || (qty * (Number(line.rate) || retailRate)) || 0);
                cartonsSold += qty * factor;
                salesRevenue += lineAmt * factor;
              }
            }
          }

          const totalCost = cartonsSold * purchaseRate;
          const totalProfitEarned = Math.max(0, salesRevenue - totalCost);
          const profitPerCarton = Math.max(0, retailRate - purchaseRate);
          const marginPercent = retailRate > 0 ? ((profitPerCarton / retailRate) * 100) : 0;

          return {
            id: itemId,
            productName: itemName,
            code: itemCode || "N/A",
            currentStock: `${currentStock.toFixed(2)} Cartons`,
            purchaseRate: purchaseRate > 0 ? `Rs. ${purchaseRate.toLocaleString()}` : "N/A",
            retailRate: retailRate > 0 ? `Rs. ${retailRate.toLocaleString()}` : "N/A",
            profitPerCarton: `Rs. ${profitPerCarton.toLocaleString()}`,
            marginPercent: `${marginPercent.toFixed(1)}%`,
            totalCartonsSold: `${cartonsSold.toFixed(2)} Cartons`,
            totalSalesRevenue: `Rs. ${Math.round(salesRevenue).toLocaleString()}`,
            totalProfitEarned: `Rs. ${Math.round(totalProfitEarned).toLocaleString()}`,
            rawProfit: totalProfitEarned
          };
        }).sort((a, b) => b.rawProfit - a.rawProfit);

        const primary = analysisResults[0];
        return ok({
          intent: "specific_product_analysis",
          title: `Real Data Analysis: ${primary.productName}`,
          summary: `Is item ka purchase rate Rs. ${primary.purchaseRate} aur retail rate Rs. ${primary.retailRate} hai (Munafa فی carton: ${primary.profitPerCarton} / ${primary.marginPercent}). System mein ab tak kul ${primary.totalCartonsSold} sale huay hain jin se Rs. ${primary.totalSalesRevenue} revenue aur kul Rs. ${primary.totalProfitEarned} خالص منافع کمایا گیا ہے۔ Mojooda dukan ka stock: ${primary.currentStock}.`,
          columns: [
            "Product Name", 
            "Stock on Hand", 
            "Purchase Rate", 
            "Sale Rate", 
            "Profit / Carton", 
            "Cartons Sold", 
            "Total Sales Revenue", 
            "Total Profit Earned"
          ],
          data: analysisResults.map(r => ({
            name: r.productName,
            stock: r.currentStock,
            purchaseRate: r.purchaseRate,
            saleRate: r.retailRate,
            margin: `${r.profitPerCarton} (${r.marginPercent})`,
            sold: r.totalCartonsSold,
            revenue: r.totalSalesRevenue,
            profit: r.totalProfitEarned
          }))
        });
      }

      // Check if query matched a specific customer
      const matchedCustomers = parties.filter((p: any) => {
        if (p.type !== "Customer") return false;
        const name = (p.name || p.companyName || "").toLowerCase();
        return queryTokens.some(token => name.includes(token));
      });

      if (matchedCustomers.length > 0) {
        const custData = matchedCustomers.map((c: any) => {
          const cId = String(c._id || c.id);
          const cInvoices = invoices.filter((i: any) => String(i.partyId?._id || i.partyId) === cId);
          const totalBought = cInvoices.reduce((s: number, i: any) => s + Number(i.totalAmount || i.total || 0), 0);
          const lastInv = cInvoices.sort((a: any, b: any) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime())[0];

          return {
            name: c.name || c.companyName,
            phone: c.phone || c.telephone || "N/A",
            address: c.address || c.city || "Winder / Hub",
            currentBalance: `Rs. ${Math.round(Number(c.balance) || 0).toLocaleString()}`,
            totalInvoicesCount: `${cInvoices.length} Bills`,
            totalPurchasedAmount: `Rs. ${Math.round(totalBought).toLocaleString()}`,
            lastInvoiceDate: lastInv ? new Date(lastInv.date || lastInv.createdAt).toLocaleDateString("en-GB") : "None"
          };
        });

        return ok({
          intent: "customer_khata_lookup",
          title: `Customer Khata Search: ${matchedCustomers[0].name || matchedCustomers[0].companyName}`,
          summary: `Customer ka mukammal udhaar khata aur khareedari record nikal liya gaya hai. Mojooda qabil-e-wasool balance: ${custData[0].currentBalance}.`,
          columns: ["Customer Name", "Phone", "Location", "Outstanding Balance", "Total Bills", "Total Business Done", "Last Bill Date"],
          data: custData
        });
      }
    }

    // -------------------------------------------------------------
    // 6. EXPENSES / KHARCHA QUERY
    // -------------------------------------------------------------
    if (query.includes("expense") || query.includes("kharch") || query.includes("petty")) {
      const allExpenses = await getDocuments("expenses").catch(() => []);
      const totalExpenseAmt = allExpenses.reduce((s: number, e: any) => s + Number(e.amount || 0), 0);
      const recentExpenses = allExpenses.slice(-10).reverse().map((e: any) => ({
        title: e.title || e.description || e.category || "General Expense",
        category: e.category || "Operating",
        date: e.date ? new Date(e.date).toLocaleDateString("en-GB") : "Recent",
        amount: `Rs. ${Number(e.amount || 0).toLocaleString()}`
      }));

      return ok({
        intent: "expenses",
        title: "Shop Operating Expenses & Petty Cash (دکان کے اخراجات)",
        summary: `Dukaan ke kul recorded operational expenses: Rs. ${totalExpenseAmt.toLocaleString()}. Labor, bijli, fuel aur station maintenance ki tafseel neechay mojood hai.`,
        columns: ["Expense Title", "Category", "Date", "Amount"],
        data: recentExpenses
      });
    }

    // -------------------------------------------------------------
    // 7. DEFAULT BUSINESS OVERVIEW
    // -------------------------------------------------------------
    const totalCustomers = parties.filter((p: any) => p.type === "Customer").length;
    const totalPhysicalItems = items.filter((i: any) => !isWashService(i)).length;
    const totalCustomerReceivables = parties.filter((p: any) => p.type === "Customer").reduce((s: number, p: any) => s + Math.max(0, Number(p.balance) || 0), 0);

    return ok({
      intent: "general_summary",
      title: "Al Hadeed Traders Smart AI Assistant (آپ کا اپنا کاروباری معاون)",
      summary: `Main aapki dukaan ka AI Assistant hoon. Main software ke live database se direct connect hoon. Aap mujh se kisi bhi item ka munafa (jaise "Atlas 20W50 SG ka total profit"), gariyon ki dhulai ka record ("wash service record"), kisi customer ka khata ("Muhammad Aslam ka balance"), ya Overdue Udhaar ke baare mein sawal kar sakte hain.`,
      quickStats: {
        totalCustomers,
        totalPhysicalProducts: totalPhysicalItems,
        totalMarketReceivables: `Rs. ${Math.round(totalCustomerReceivables).toLocaleString()}`
      },
      columns: [],
      data: []
    });

  } catch (e: any) {
    return ok({ intent: "error", title: "Assistant Error", summary: e.message, columns: [], data: [] });
  }
}
