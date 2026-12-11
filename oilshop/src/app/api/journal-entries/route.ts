import { fail, ok } from "@/lib/api";
import { getAllJournalEntries, createJournalEntry } from "@/lib/firestore/journalRepository";
import { getDocuments } from "@/lib/firestore/genericRepository";
import { createCashPayment, createCashReceipt } from "@/lib/firestore/paymentsRepository";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const partyId = searchParams.get("partyId");
  const accountCode = searchParams.get("accountCode");
  const accountId = searchParams.get("accountId");
  const accountTitle = searchParams.get("accountTitle");
  const fromDate = searchParams.get("fromDate");
  const toDate = searchParams.get("toDate");

  try {
    // 1. Fetch from journal_entries, cash_payments, and bank_payments
    const [entriesA, entriesB, allCashPayments, allBankPayments] = await Promise.all([
      getDocuments("journal_entries").catch(() => []),
      getAllJournalEntries(partyId || undefined).catch(() => []),
      getDocuments("cash_payments").catch(() => []),
      getDocuments("bank_payments").catch(() => []),
    ]);

    // Deduplicate by _id or unique fingerprint
    const seen = new Set<string>();
    let rows: any[] = [];
    for (const item of [...(Array.isArray(entriesA) ? entriesA : []), ...(Array.isArray(entriesB) ? entriesB : [])]) {
      const key = String(item._id || item.id || `${item.voucherNo}_${item.accountCode}_${item.date}_${item.debit}_${item.credit}`);
      if (!seen.has(key)) {
        seen.add(key);
        rows.push({
          ...item,
          type: item.type || (String(item.voucherNo || "").startsWith("CPV") ? "CPV" : String(item.voucherNo || "").startsWith("BPV") ? "BPV" : "Journal")
        });
      }
    }

    const cleanTarget = String(accountCode || "").trim().toLowerCase();
    const numTarget = cleanTarget.replace(/^0+/, "");
    const targetId = String(accountId || "").trim().toLowerCase();

    // Synthesize cash payments for this account if not already in journal entries
    if (cleanTarget || targetId) {
      (allCashPayments || []).forEach((p: any) => {
        if (p.status === "Cancelled" || p.status === "cancelled") return;
        const pAccId = String(p.accountId?._id || p.accountId || "").toLowerCase();
        const pAccCode = String(p.accountCode || "").toLowerCase();
        const pNumCode = pAccCode.replace(/^0+/, "");

        const isDirectMatch = (targetId && pAccId === targetId) ||
          (cleanTarget && (pAccCode === cleanTarget || (numTarget && pNumCode === numTarget)));

        if (isDirectMatch) {
          const vKey = `${p.voucherNo || p._id}_${cleanTarget || targetId}`;
          if (!seen.has(vKey)) {
            seen.add(vKey);
            rows.push({
              _id: `cp_${p._id}`,
              voucherNo: p.voucherNo || `CPV-${String(p._id).slice(-5)}`,
              date: p.date || p.createdAt,
              accountCode: accountCode || pAccCode,
              accountTitle: p.accountTitle || p.account || accountTitle || "Expense",
              debit: Number(p.amount) || 0,
              credit: 0,
              remarks: p.narration || p.notes || p.remarks || "Cash Payment Expense",
              payee: p.payee || p.partyName || p.vendor || "",
              type: "CPV",
              partyId: p.partyId || null
            });
          }
        }

        // Check contra lines (e.g. petty cash or multi-line expense payments)
        if (Array.isArray(p.contraLines)) {
          p.contraLines.forEach((cl: any, idx: number) => {
            const clId = String(cl.accountId?._id || cl.accountId || "").toLowerCase();
            const clCode = String(cl.accountCode || "").toLowerCase();
            const clNum = clCode.replace(/^0+/, "");
            if ((targetId && clId === targetId) || (cleanTarget && (clCode === cleanTarget || (numTarget && clNum === numTarget)))) {
              const vKey = `${p.voucherNo || p._id}_${cleanTarget || targetId}_cl_${idx}`;
              if (!seen.has(vKey)) {
                seen.add(vKey);
                rows.push({
                  _id: `cp_cl_${p._id}_${idx}`,
                  voucherNo: p.voucherNo || `CPV-${String(p._id).slice(-5)}`,
                  date: p.date || p.createdAt,
                  accountCode: accountCode || clCode,
                  accountTitle: cl.accountTitle || cl.account || accountTitle || "Expense",
                  debit: Number(cl.amount) || 0,
                  credit: 0,
                  remarks: cl.narration || cl.remarks || cl.description || p.narration || "Expense",
                  payee: p.payee || p.partyName || p.vendor || "",
                  type: "CPV",
                  partyId: p.partyId || null
                });
              }
            }
          });
        }
      });

      // Synthesize bank payments
      (allBankPayments || []).forEach((p: any) => {
        if (p.status === "Cancelled" || p.status === "cancelled") return;
        const pAccId = String(p.accountId?._id || p.accountId || "").toLowerCase();
        const pAccCode = String(p.accountCode || "").toLowerCase();
        const pNumCode = pAccCode.replace(/^0+/, "");

        const isDirectMatch = (targetId && pAccId === targetId) ||
          (cleanTarget && (pAccCode === cleanTarget || (numTarget && pNumCode === numTarget)));

        if (isDirectMatch) {
          const vKey = `${p.voucherNo || p._id}_${cleanTarget || targetId}_bp`;
          if (!seen.has(vKey)) {
            seen.add(vKey);
            rows.push({
              _id: `bp_${p._id}`,
              voucherNo: p.voucherNo || `BPV-${String(p._id).slice(-5)}`,
              date: p.date || p.createdAt,
              accountCode: accountCode || pAccCode,
              accountTitle: p.accountTitle || p.account || accountTitle || "Bank Payment Expense",
              debit: Number(p.amount) || 0,
              credit: 0,
              remarks: p.narration || p.notes || p.remarks || "Bank Payment Expense",
              payee: p.payee || p.partyName || p.vendor || "",
              type: "BPV",
              partyId: p.partyId || null
            });
          }
        }
      });
    }

    if (partyId) {
      rows = rows.filter((r: any) => String(r.partyId || "") === partyId);
    }

    // Strict account filtering
    if (accountCode || accountId) {
      rows = rows.filter((r: any) => {
        const rawCode = String(r.accountCode || "").trim().toLowerCase();
        const numCode = rawCode.replace(/^0+/, "");
        const accId = String(r.accountId || "").trim().toLowerCase();

        const codeMatch = cleanTarget && (rawCode === cleanTarget || (numTarget && numCode === numTarget));
        const idMatch = targetId && (accId === targetId || rawCode === targetId);

        if (!codeMatch && !idMatch) return false;

        // Disallow unrelated sales invoice entries from leaking into expense accounts
        const remarksLower = String(r.remarks || "").toLowerCase();
        const voucherUpper = String(r.voucherNo || "").toUpperCase();
        const isExpense = cleanTarget.startsWith("0786") || cleanTarget.includes("786") || cleanTarget === "9865" || cleanTarget.startsWith("5") || cleanTarget.startsWith("6") || cleanTarget.includes("exp");
        if (isExpense) {
          if (remarksLower.includes("sales invoice") || remarksLower.includes("sale invoice") || voucherUpper.startsWith("SI-") || voucherUpper.startsWith("SL-") || voucherUpper.startsWith("INV-")) {
            return false;
          }
        }

        return true;
      });
    } else if (accountTitle) {
      const titleTarget = String(accountTitle || "").trim().toLowerCase();
      rows = rows.filter((r: any) => {
        const rawTitle = String(r.accountTitle || r.account || "").trim().toLowerCase();
        return rawTitle.includes(titleTarget);
      });
    }

    const typeParam = searchParams.get("type");
    if (typeParam && typeParam !== "All") {
      rows = rows.filter((r: any) => String(r.type || "").toUpperCase() === typeParam.toUpperCase());
    }

    if (fromDate || toDate) {
      const fromTime = fromDate ? new Date(fromDate).setHours(0, 0, 0, 0) : 0;
      const toTime = toDate ? new Date(toDate).setHours(23, 59, 59, 999) : Infinity;

      rows = rows.filter((r: any) => {
        const d = new Date(r.date || r.createdAt || 0).getTime();
        return d >= fromTime && d <= toTime;
      });
    }

    // Sort chronologically ascending for proper ledger accounting
    rows.sort((a: any, b: any) => {
      const tA = new Date(a.date || a.createdAt || 0).getTime();
      const tB = new Date(b.date || b.createdAt || 0).getTime();
      return tA - tB;
    });

    return ok(rows);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    let created;
    if (body.entries && Array.isArray(body.entries)) {
      created = await Promise.all(body.entries.map((entry: any) => createJournalEntry(entry)));
    } else {
      created = await createJournalEntry(body);
    }

    const partyId = body.partyId;
    const partyType = body.partyType;

    if (partyId && partyType) {
      const amount = Number(body.amount) || 0;
      const date = body.date || new Date().toISOString().split("T")[0];
      const remarks = body.remarks || "";
      const voucherNo = body.voucherNo || `JV-${Date.now()}`;

      if (partyType === "vendor") {
        await createCashPayment({
          voucherNo,
          paymentType: "party",
          date,
          partyId,
          vendor: String(partyId),
          amount,
          narration: remarks,
          status: "Posted",
        });
      } else if (partyType === "customer") {
        await createCashReceipt({
          receiptNumber: voucherNo,
          receiptType: "party",
          date,
          partyId,
          amount,
          narration: remarks,
          status: "Posted",
        });
      }
    }

    return ok(created, 201);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export const dynamic = "force-dynamic";
