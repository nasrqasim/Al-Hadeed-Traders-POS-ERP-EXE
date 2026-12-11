import { ok } from "@/lib/api";
import { getDocuments } from "@/lib/firestore/genericRepository";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");

    const fromTime = fromDate ? new Date(fromDate).setHours(0, 0, 0, 0) : 0;
    const toTime = toDate ? new Date(toDate).setHours(23, 59, 59, 999) : Infinity;

    const [invoices, cashReceipts, cashPayments, bankReceipts, bankPayments, otherIncomes] = await Promise.all([
      getDocuments("invoices"),
      getDocuments("cashreceipts"),
      getDocuments("cashpayments"),
      getDocuments("bankreceipts"),
      getDocuments("bankpayments"),
      getDocuments("otherincomes")
    ]);

    let openingInflow = 0;
    let openingOutflow = 0;

    let totalInflow = 0;
    let totalOutflow = 0;

    const operating: any[] = [];
    const investing: any[] = [];
    const financing: any[] = [];

    // 1. Process Sale Invoices (Direct cash counter sales)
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
            totalInflow += cashAmt;
            operating.push({
              date: inv.date || inv.createdAt,
              remarks: `Sale Counter Collection (${inv.invoiceNo || 'Sale'})`,
              amount: cashAmt
            });
          }
        }
      } else if (isPurchase) {
        const paidAmt = Number(inv.amountReceived) || Number(inv.amountPaid) || (inv.paymentTerms === "Cash" || inv.paymentMethod === "Cash" ? Number(inv.totalAmount || 0) : 0);
        if (paidAmt > 0) {
          if (t < fromTime) {
            openingOutflow += paidAmt;
          } else if (t <= toTime) {
            totalOutflow += paidAmt;
            operating.push({
              date: inv.date || inv.createdAt,
              remarks: `Direct Purchase Payment (${inv.invoiceNo || 'Purchase'})`,
              amount: -paidAmt
            });
          }
        }
      }
    });

    // 2. Cash Receipts & Bank Receipts
    cashReceipts.forEach((r: any) => {
      const t = new Date(r.date || r.createdAt || 0).getTime();
      const amt = Number(r.amount || 0);
      if (amt > 0) {
        if (t < fromTime) {
          openingInflow += amt;
        } else if (t <= toTime) {
          totalInflow += amt;
          operating.push({
            date: r.date || r.createdAt,
            remarks: r.narration || r.remarks || `Cash Receipt (${r.receiptNumber || 'CR'})`,
            amount: amt
          });
        }
      }
    });

    bankReceipts.forEach((r: any) => {
      const t = new Date(r.date || r.createdAt || 0).getTime();
      const amt = Number(r.amount || 0);
      if (amt > 0) {
        if (t < fromTime) {
          openingInflow += amt;
        } else if (t <= toTime) {
          totalInflow += amt;
          operating.push({
            date: r.date || r.createdAt,
            remarks: r.narration || r.remarks || `Bank Receipt (${r.receiptNumber || 'BR'})`,
            amount: amt
          });
        }
      }
    });

    // 3. Other Incomes
    otherIncomes.forEach((inc: any) => {
      const t = new Date(inc.date || inc.createdAt || 0).getTime();
      const amt = Number(inc.amount || 0);
      if (amt > 0) {
        if (t < fromTime) {
          openingInflow += amt;
        } else if (t <= toTime) {
          totalInflow += amt;
          operating.push({
            date: inc.date || inc.createdAt,
            remarks: inc.narration || inc.title || "Other Income",
            amount: amt
          });
        }
      }
    });

    // 4. Cash Payments & Bank Payments
    cashPayments.forEach((p: any) => {
      const t = new Date(p.date || p.createdAt || 0).getTime();
      const amt = Number(p.amount || 0);
      if (amt > 0) {
        if (t < fromTime) {
          openingOutflow += amt;
        } else if (t <= toTime) {
          totalOutflow += amt;
          operating.push({
            date: p.date || p.createdAt,
            remarks: p.narration || p.remarks || `Cash Payment (${p.voucherNo || 'CP'})`,
            amount: -amt
          });
        }
      }
    });

    bankPayments.forEach((p: any) => {
      const t = new Date(p.date || p.createdAt || 0).getTime();
      const amt = Number(p.amount || 0);
      if (amt > 0) {
        if (t < fromTime) {
          openingOutflow += amt;
        } else if (t <= toTime) {
          totalOutflow += amt;
          operating.push({
            date: p.date || p.createdAt,
            remarks: p.narration || p.remarks || `Bank Payment (${p.voucherNo || 'BP'})`,
            amount: -amt
          });
        }
      }
    });

    const calculatedOpening = fromTime > 0 ? (openingInflow - openingOutflow) : 0;
    const openingBalance = Math.max(0, calculatedOpening);
    const closingBalance = openingBalance + totalInflow - totalOutflow;

    return ok({
      openingBalance,
      totalInflow,
      totalOutflow,
      closingBalance,
      netCashFlow: totalInflow - totalOutflow,
      details: {
        operating,
        investing,
        financing
      }
    });
  } catch (error: any) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
