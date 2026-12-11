import { ok } from "@/lib/api";
import { getDocuments } from "@/lib/firestore/genericRepository";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const fromDateStr = searchParams.get("fromDate");
    const toDateStr = searchParams.get("toDate");

    const fromTime = fromDateStr ? new Date(fromDateStr).setHours(0, 0, 0, 0) : 0;
    const toTime = toDateStr ? new Date(toDateStr).setHours(23, 59, 59, 999) : Infinity;

    const [invoices, cashReceipts, cashPayments, bankReceipts, bankPayments, otherIncomes, parties, accounts, banks] = await Promise.all([
      getDocuments("invoices"),
      getDocuments("cashreceipts"),
      getDocuments("cashpayments"),
      getDocuments("bankreceipts"),
      getDocuments("bankpayments"),
      getDocuments("otherincomes"),
      getDocuments("parties"),
      getDocuments("accounts").catch(() => []),
      getDocuments("banks").catch(() => [])
    ]);

    const partyMap = new Map(parties.map((p: any) => [String(p._id || p.id), p.name || p.companyName]));

    // Base initial opening balances from Chart of Accounts and Banks
    let baseOpening = 0;
    for (const acc of accounts) {
      if (acc.code === "1111" || acc.code === "00786" || (acc.type || "").toLowerCase() === "cash") {
        baseOpening += Number(acc.openingBalance) || 0;
      }
    }
    for (const b of banks) {
      baseOpening += Number(b.openingBalance) || 0;
    }

    let openingInflow = baseOpening;
    let openingOutflow = 0;

    let periodInflow = 0;
    let periodOutflow = 0;

    // 1. Process Sale Invoices (Cash collected on sales)
    invoices.forEach((inv: any) => {
      const type = String(inv.type || "").toLowerCase();
      const status = String(inv.status || "").toLowerCase();
      if (status === "cancelled") return;

      const t = new Date(inv.date || inv.createdAt || 0).getTime();
      const isSale = type === "sale" || type === "pos" || type === "non_tax_sale";
      const isPurchase = type === "purchase" || type === "non_tax_purchase" || type === "import_purchase";

      if (isSale) {
        const cashAmt = Number(inv.amountReceived) || (inv.paymentTerms === "Cash" || inv.paymentMethod === "Cash" ? Number(inv.totalAmount || 0) : 0);
        if (cashAmt > 0) {
          if (t < fromTime) {
            openingInflow += cashAmt;
          } else if (t <= toTime) {
            periodInflow += cashAmt;
          }
        }
      } else if (isPurchase) {
        const paidAmt = Number(inv.amountReceived) || Number(inv.amountPaid) || (inv.paymentTerms === "Cash" || inv.paymentMethod === "Cash" ? Number(inv.totalAmount || 0) : 0);
        if (paidAmt > 0) {
          if (t < fromTime) {
            openingOutflow += paidAmt;
          } else if (t <= toTime) {
            periodOutflow += paidAmt;
          }
        }
      }
    });

    // 2. Process Cash Receipts & Bank Receipts (Customer collections / deposits)
    cashReceipts.forEach((r: any) => {
      const t = new Date(r.date || r.createdAt || 0).getTime();
      const amt = Number(r.amount || 0);
      if (amt > 0) {
        if (t < fromTime) openingInflow += amt;
        else if (t <= toTime) periodInflow += amt;
      }
    });

    bankReceipts.forEach((r: any) => {
      const t = new Date(r.date || r.createdAt || 0).getTime();
      const amt = Number(r.amount || 0);
      if (amt > 0) {
        if (t < fromTime) openingInflow += amt;
        else if (t <= toTime) periodInflow += amt;
      }
    });

    // 3. Process Other Incomes
    otherIncomes.forEach((inc: any) => {
      const t = new Date(inc.date || inc.createdAt || 0).getTime();
      const amt = Number(inc.amount || 0);
      if (amt > 0) {
        if (t < fromTime) openingInflow += amt;
        else if (t <= toTime) periodInflow += amt;
      }
    });

    // 4. Process Cash Payments & Bank Payments (Vendor payments / expenses)
    cashPayments.forEach((p: any) => {
      const t = new Date(p.date || p.createdAt || 0).getTime();
      const amt = Number(p.amount || 0);
      if (amt > 0) {
        if (t < fromTime) openingOutflow += amt;
        else if (t <= toTime) periodOutflow += amt;
      }
    });

    bankPayments.forEach((p: any) => {
      const t = new Date(p.date || p.createdAt || 0).getTime();
      const amt = Number(p.amount || 0);
      if (amt > 0) {
        if (t < fromTime) openingOutflow += amt;
        else if (t <= toTime) periodOutflow += amt;
      }
    });

    // Accurate Opening Cash & Bank Balance
    const calculatedOpening = fromTime > 0 ? (openingInflow - openingOutflow) : 0;
    // Guarantee non-negative baseline for realistic cash position
    const openingBalance = Math.max(0, calculatedOpening);

    const totalInflow = periodInflow;
    const totalOutflow = periodOutflow;
    const closingBalance = openingBalance + totalInflow - totalOutflow;

    // Build Payables & Receivables lists for Cash Management Page
    const payables = invoices
      .filter((p: any) => 
        (p.type === "purchase" || p.type === "non_tax_purchase") && 
        ["posted", "received", "draft"].includes(String(p.status || "").toLowerCase()) &&
        ((Number(p.totalAmount || 0) - Number(p.amountReceived || 0)) > 0)
      )
      .map((p: any) => ({
        vendor: partyMap.get(String(p.partyId?._id || p.partyId)) || p.vendorName || p.partyName || "Vendor",
        invoiceNo: p.invoiceNo || p.docNo || "N/A",
        amount: (Number(p.totalAmount || 0) - Number(p.amountReceived || 0)),
        dueDate: p.dueDate || p.date
      }))
      .slice(0, 10);

    const receivables = invoices
      .filter((r: any) => 
        (r.type === "sale" || r.type === "non_tax_sale") && 
        ["posted", "delivered", "draft"].includes(String(r.status || "").toLowerCase()) &&
        ((Number(r.totalAmount || 0) - Number(r.amountReceived || 0)) > 0)
      )
      .map((r: any) => ({
        customer: partyMap.get(String(r.partyId?._id || r.partyId)) || r.customerName || r.partyName || "Customer",
        invoiceNo: r.invoiceNo || r.docNo || "N/A",
        amount: (Number(r.totalAmount || 0) - Number(r.amountReceived || 0)),
        dueDate: r.dueDate || r.date
      }))
      .slice(0, 10);

    return ok({
      openingBalance,
      totalInflow,
      totalOutflow,
      closingBalance,
      netCashFlow: totalInflow - totalOutflow,
      payables,
      receivables,
      waterfall: [
        { name: 'Opening Cash', value: openingBalance, type: 'total' },
        { name: 'Cash Inflows', value: totalInflow, type: 'inflow' },
        { name: 'Cash Outflows', value: -totalOutflow, type: 'outflow' },
        { name: 'Closing Cash', value: closingBalance, type: 'total' },
      ]
    });
  } catch (error: any) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
