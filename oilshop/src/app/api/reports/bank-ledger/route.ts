import { fail, ok } from "@/lib/api";
import { getDocuments } from "@/lib/firestore/genericRepository";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const bankId = searchParams.get("bankId");

    const [
      allBanks,
      allAccounts,
      allParties,
      bankReceipts,
      bankPayments,
      allInvoices,
      fundTransfers,
      journalEntries
    ] = await Promise.all([
      getDocuments("banks"),
      getDocuments("accounts"),
      getDocuments("parties"),
      getDocuments("bank_receipts"),
      getDocuments("bank_payments"),
      getDocuments("invoices"),
      getDocuments("fund_transfers"),
      getDocuments("journal_entries")
    ]);

    if (!allBanks || allBanks.length === 0) {
      return fail("No bank accounts found", 404);
    }

    const partyMap = new Map<string, string>();
    allParties.forEach((p: any) => {
      const id = String(p._id || p.id);
      partyMap.set(id, p.companyName || p.name);
    });

    // Check if Cash or Bank
    const isCashTarget = bankId && (String(bankId).toLowerCase().includes("cash") || bankId === "cash_in_hand");

    let targetBank: any = null;
    let initialOpening = 0;
    let bankName = "";

    if (isCashTarget) {
      const cashAcc = allAccounts.find((a: any) => 
        String(a.type || "").toLowerCase() === "cash" || 
        String(a.title || a.name || "").toLowerCase().includes("cash") ||
        a.code === "1000" || a.code === "00786"
      ) || allAccounts[0];
      targetBank = {
        _id: "cash_in_hand",
        id: "cash_in_hand",
        name: cashAcc?.title || cashAcc?.name || "Cash in Hand",
        accountNo: "COUNTER-CASH",
        accountTitle: "Shop Counter Cash",
        type: "Cash Account",
        branch: "Main Shop",
        balance: Number(cashAcc?.balance || cashAcc?.openingBalance || 0)
      };
      initialOpening = Number(cashAcc?.openingBalance || 0);
      bankName = targetBank.name;
    } else {
      targetBank = bankId 
        ? allBanks.find((b: any) => String(b._id || b.id) === String(bankId) || b.code === bankId || b.name.toLowerCase() === bankId.toLowerCase())
        : (allBanks.find((b: any) => b.isDefault) || allBanks[0]);

      if (!targetBank) {
        targetBank = allBanks[0];
      }
      initialOpening = Number(targetBank.openingBalance || 0);
      bankName = targetBank.name;
    }

    const targetBankIdStr = String(targetBank._id || targetBank.id);
    const targetBankNameLower = String(targetBank.name || "").toLowerCase();

    const txs: any[] = [];
    const seenVouchers = new Set<string>();

    // 1. Bank Receipts
    bankReceipts.forEach((r: any) => {
      if (r.status === "Cancelled" || r.status === "cancelled") return;
      const rBankId = String(r.bankAccount || r.bankAccountId || "");
      const rBankName = String(r.bankName || "").toLowerCase();
      if (rBankId === targetBankIdStr || (rBankName && rBankName === targetBankNameLower)) {
        const amt = Number(r.amount || r.netAmount || 0);
        if (amt > 0) {
          const partyIdStr = String(r.partyId || r.party || r.customerId || "");
          const partyName = partyMap.get(partyIdStr) || r.partyName || r.customerName || r.party || "Customer";
          const vNo = r.receiptNumber || r.voucherNo || "BRV";
          seenVouchers.add(vNo);
          txs.push({
            date: new Date(r.date || r.createdAt),
            voucherNo: vNo,
            docId: r._id || r.id,
            type: "Bank Receipt",
            module: "Receipts",
            partyName,
            description: r.narration || r.remarks || `Bank Receipt from ${partyName}`,
            debit: amt,
            credit: 0,
            reference: r.instrumentNo || r.reference || "",
            receiptId: r._id || r.id
          });
        }
      }
    });

    // 2. Bank Payments
    bankPayments.forEach((p: any) => {
      if (p.status === "Cancelled" || p.status === "cancelled") return;
      const pBankId = String(p.bankAccount || p.bankAccountId || "");
      const pBankName = String(p.bankName || "").toLowerCase();
      if (pBankId === targetBankIdStr || (pBankName && pBankName === targetBankNameLower)) {
        const amt = Number(p.netPaid || p.amount || 0);
        if (amt > 0) {
          const partyIdStr = String(p.partyId || p.vendor || p.vendorId || "");
          const partyName = partyMap.get(partyIdStr) || p.partyName || p.vendorName || p.vendor || "Vendor";
          const vNo = p.voucherNo || p.paymentNumber || "BPV";
          seenVouchers.add(vNo);
          txs.push({
            date: new Date(p.date || p.createdAt),
            voucherNo: vNo,
            docId: p._id || p.id,
            type: "Bank Payment",
            module: "Payments",
            partyName,
            description: p.narration || p.remarks || `Bank Payment to ${partyName}`,
            debit: 0,
            credit: amt,
            reference: p.chequeNo || p.reference || "",
            paymentId: p._id || p.id
          });
        }
      }
    });

    // 3. Sales Invoices paid through this bank
    allInvoices.forEach((inv: any) => {
      if (inv.status === "cancelled" || inv.status === "Cancelled") return;
      const isSale = ["sale", "non_tax_sale", "pos", "challan"].includes(inv.type);
      const isPurchase = ["purchase", "non_tax_purchase", "import_purchase"].includes(inv.type);
      
      const invBankId = String(inv.paymentAccountId || inv.bankId || inv.bankAccountId || "");
      const invBankName = String(inv.bankName || "").toLowerCase();
      const isTargetBank = invBankId === targetBankIdStr || (invBankName && invBankName === targetBankNameLower);

      if (isSale && isTargetBank) {
        const total = Number(inv.totalAmount) || 0;
        const amtRecv = Number(inv.amountReceived) || 0;
        const isCredit = (inv.paymentMethod || "").toLowerCase() === "credit" || inv.isCreditBill;
        const paid = isCredit ? Math.min(total, amtRecv) : (inv.status === "paid" || inv.balance === 0 || (inv.paymentMethod || "").toLowerCase() === "bank" ? total : amtRecv);

        if (paid > 0) {
          const vNo = inv.invoiceNo || "SI";
          const partyIdStr = String(inv.partyId?._id || inv.partyId?.id || inv.partyId || "");
          const partyName = partyMap.get(partyIdStr) || inv.partyName || inv.customerName || "Customer";
          txs.push({
            date: new Date(inv.date || inv.createdAt),
            voucherNo: vNo,
            docId: inv._id || inv.id,
            invoiceId: inv._id || inv.id,
            invoiceNo: vNo,
            type: inv.type === "pos" ? "POS Bank Sale" : "Sale Invoice",
            module: "Sales",
            partyName,
            description: inv.remarks || `Sales payment received via ${bankName} (${vNo})`,
            debit: paid,
            credit: 0,
            reference: inv.reference || "",
            isInvoice: true
          });
        }
      } else if (isPurchase && isTargetBank) {
        const total = Number(inv.totalAmount) || 0;
        const amtPaid = Number(inv.amountPaid) || Number(inv.amountReceived) || 0;
        const paid = inv.status === "paid" || inv.balance === 0 || (inv.paymentMethod || "").toLowerCase() === "bank" ? total : amtPaid;

        if (paid > 0) {
          const vNo = inv.invoiceNo || "PI";
          const partyIdStr = String(inv.partyId?._id || inv.partyId?.id || inv.partyId || "");
          const partyName = partyMap.get(partyIdStr) || inv.partyName || inv.vendorName || "Vendor";
          txs.push({
            date: new Date(inv.date || inv.createdAt),
            voucherNo: vNo,
            docId: inv._id || inv.id,
            invoiceId: inv._id || inv.id,
            invoiceNo: vNo,
            type: "Purchase Invoice",
            module: "Purchases",
            partyName,
            description: inv.remarks || `Purchase payment paid via ${bankName} (${vNo})`,
            debit: 0,
            credit: paid,
            reference: inv.reference || "",
            isInvoice: true
          });
        }
      }
    });

    // 4. Fund Transfers
    fundTransfers.forEach((ft: any) => {
      const fromId = String(ft.fromAccountId || "");
      const toId = String(ft.toAccountId || "");
      const amt = Number(ft.amount) || 0;
      if (amt <= 0) return;

      const vNo = ft.voucherNo || "FT";

      if (toId === targetBankIdStr || (isCashTarget && fromId !== toId && toId.toLowerCase().includes("cash"))) {
        // INFLOW: Received from another account
        txs.push({
          date: new Date(ft.date || ft.createdAt),
          voucherNo: vNo,
          docId: ft._id || ft.id,
          type: "Fund Transfer (In)",
          module: "Banking",
          partyName: ft.fromAccountName || "Transfer Source",
          description: ft.narration || `Transfer received from ${ft.fromAccountName}`,
          debit: amt,
          credit: 0,
          reference: ft.reference || "",
          isTransfer: true
        });
      } else if (fromId === targetBankIdStr || (isCashTarget && fromId !== toId && fromId.toLowerCase().includes("cash"))) {
        // OUTFLOW: Transferred to another account
        txs.push({
          date: new Date(ft.date || ft.createdAt),
          voucherNo: vNo,
          docId: ft._id || ft.id,
          type: "Fund Transfer (Out)",
          module: "Banking",
          partyName: ft.toAccountName || "Transfer Destination",
          description: ft.narration || `Transfer sent to ${ft.toAccountName}`,
          debit: 0,
          credit: amt,
          reference: ft.reference || "",
          isTransfer: true
        });
      }
    });

    // 5. Journal Entries (Miscellaneous direct entries not already covered)
    journalEntries.forEach((je: any) => {
      const jeBankId = String(je.bankId || "");
      const jeTitle = String(je.accountTitle || "").toLowerCase();
      const vNo = je.voucherNo || "";
      if (seenVouchers.has(vNo)) return; // prevent double counting

      if (jeBankId === targetBankIdStr || (jeTitle && jeTitle === targetBankNameLower)) {
        const d = Number(je.debit) || 0;
        const c = Number(je.credit) || 0;
        if (d > 0 || c > 0) {
          txs.push({
            date: new Date(je.date || je.createdAt),
            voucherNo: vNo,
            docId: je._id || je.id,
            invoiceId: je.invoiceId || null,
            invoiceNo: je.voucherNo,
            type: "Journal Entry",
            module: "General Ledger",
            partyName: je.partyName || "General",
            description: je.remarks || "Bank Journal Entry",
            debit: d,
            credit: c,
            reference: je.reference || "",
            isInvoice: !!je.invoiceId
          });
        }
      }
    });

    // Sort chronologically
    txs.sort((a, b) => a.date.getTime() - b.date.getTime());

    let running = initialOpening;
    let totalInflow = 0;
    let totalOutflow = 0;

    txs.forEach((t: any) => {
      running += (t.debit || 0) - (t.credit || 0);
      t.runningBalance = running;
      totalInflow += (t.debit || 0);
      totalOutflow += (t.credit || 0);
    });

    const closingBalance = running;

    return ok({
      bank: {
        _id: targetBank._id || targetBank.id,
        name: targetBank.name,
        accountNo: targetBank.accountNo || "",
        accountTitle: targetBank.accountTitle || "",
        branch: targetBank.branch || "",
        type: targetBank.type || "Current Account",
        balance: closingBalance
      },
      availableBanks: allBanks.map((b: any) => ({
        _id: b._id || b.id,
        name: b.name,
        accountNo: b.accountNo,
        accountTitle: b.accountTitle,
        balance: b.balance
      })),
      opening: initialOpening,
      totalInflow,
      totalOutflow,
      closing: closingBalance,
      transactions: txs
    });
  } catch (error: any) {
    console.error("Bank Ledger API error:", error);
    return fail(error.message || "Failed to load bank ledger", 500);
  }
}
