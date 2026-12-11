import { fail, ok } from "@/lib/api";
import { getAllInvoices, createInvoice, getInvoiceByNo } from "@/lib/firestore/invoicesRepository";
import { getAllParties } from "@/lib/firestore/partiesRepository";
import { getDocuments } from "@/lib/firestore/genericRepository";
import { generateInvoiceJournalEntries, recalculatePartyBalance } from "@/services/posting/invoicePostingHelper";
import { normalizeInvoicePayload } from "@/lib/invoicePayload";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { compareInvoicesDesc } from "@/lib/invoiceSort";
import { isInvoiceFullyPaid } from "@/lib/invoicePayment";

export const dynamic = 'force-dynamic';

// Server-side in-flight mutex to eliminate race-condition double saves
const inFlightInvoiceSaves = new Map<string, Promise<any>>();

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const type = searchParams.get("type");
    const partyId = searchParams.get("partyId");
    const statusFilter = searchParams.get("status")?.toLowerCase().trim();
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");
    const dateFilter = searchParams.get("date");
    const search = searchParams.get("search")?.toLowerCase().trim();
    const limitParam = searchParams.get("limit");
    const pageParam = searchParams.get("page");
    const paginatedFlag = searchParams.get("paginated") === "1";

    const [allInvoices, allParties, allBanks] = await Promise.all([
      getAllInvoices(type || undefined),
      getAllParties(),
      getDocuments("banks").catch(() => [])
    ]);

    const partyMap = new Map(allParties.map((p: any) => [String(p._id || p.id), p]));
    const bankMap = new Map(allBanks.map((b: any) => [String(b._id || b.id), b]));

    const enrichInvoice = (inv: any) => {
      const rawPid = String(inv.partyId?._id || inv.partyId?.id || inv.partyId || inv.vendorId || inv.customerId || inv.party || "");
      const matchedParty = rawPid ? partyMap.get(rawPid) : null;

      const partyObj = matchedParty
        ? {
            _id: matchedParty._id || matchedParty.id,
            name: matchedParty.name,
            companyName: matchedParty.companyName || matchedParty.name,
            type: matchedParty.type,
            phone: matchedParty.phone,
            address: matchedParty.address || matchedParty.city || "",
            city: matchedParty.city || "",
            balance: Number(matchedParty.balance) || 0,
            creditLimit: Number(matchedParty.creditLimit) || 0
          }
        : (typeof inv.partyId === "object" && inv.partyId !== null ? inv.partyId : null);

      const resolvedPartyName = matchedParty?.companyName || matchedParty?.name || inv.partyName || inv.customerName || inv.vendorName || (partyObj?.companyName || partyObj?.name);

      const bankIdStr = String(inv.bankId || inv.paymentAccountId || "");
      const matchedBank = bankIdStr && bankIdStr !== "cash" && bankIdStr !== "credit" ? bankMap.get(bankIdStr) : null;
      const resolvedBankName = inv.bankName || matchedBank?.name || matchedBank?.bankName || "";

      return {
        ...inv,
        partyId: partyObj || inv.partyId,
        partyName: resolvedPartyName,
        customerName: inv.customerName || resolvedPartyName,
        vendorName: inv.vendorName || resolvedPartyName,
        customerPhone: inv.customerPhone || matchedParty?.phone || "",
        customerAddress: inv.customerAddress || matchedParty?.address || matchedParty?.city || "",
        bankName: resolvedBankName
      };
    };

    // Global counts for this invoice type (before table filter narrowing)
    const summary = {
      totalCount: allInvoices.length,
      paidCount: allInvoices.filter(isInvoiceFullyPaid).length,
      postedCount: allInvoices.filter((i: any) => String(i.status || "").toLowerCase() === "posted").length,
      draftCount: allInvoices.filter((i: any) => String(i.status || "").toLowerCase() === "draft").length,
    };

    let filtered = allInvoices;

    if (partyId) {
      filtered = filtered.filter((r: any) => String(r.partyId?._id || r.partyId?.id || r.partyId) === String(partyId));
    }

    if (statusFilter) {
      if (statusFilter === "paid") {
        filtered = filtered.filter(isInvoiceFullyPaid);
      } else {
        filtered = filtered.filter((r: any) => String(r.status || "").toLowerCase() === statusFilter);
      }
    }

    if (dateFilter) {
      const targetDay = dateFilter.slice(0, 10);
      filtered = filtered.filter((r: any) => {
        const dStr = typeof r.date === "string" ? r.date.slice(0, 10) : new Date(r.date || r.createdAt || 0).toISOString().slice(0, 10);
        return dStr === targetDay;
      });
    } else if (fromDate || toDate) {
      const fromTime = fromDate ? new Date(fromDate).setHours(0, 0, 0, 0) : 0;
      const toTime = toDate ? new Date(toDate).setHours(23, 59, 59, 999) : Infinity;
      filtered = filtered.filter((r: any) => {
        const t = new Date(r.date || r.createdAt || 0).getTime();
        return t >= fromTime && t <= toTime;
      });
    }

    if (search) {
      filtered = filtered.filter((r: any) => {
        const rawPid = String(r.partyId?._id || r.partyId?.id || r.partyId || "");
        const matchedParty = rawPid ? partyMap.get(rawPid) : null;
        const invNo = String(r.invoiceNo || r.serialNo || "").toLowerCase();
        const party = String(matchedParty?.companyName || matchedParty?.name || r.partyName || r.customerName || r.vendorName || "").toLowerCase();
        const ref = String(r.reference || "").toLowerCase();
        const reg = String(r.regNo || "").toLowerCase();
        return invNo.includes(search) || party.includes(search) || ref.includes(search) || reg.includes(search);
      });
    }

    // Sort newest saved invoices first (latest on top)
    const sorted = [...filtered].sort(compareInvoicesDesc);

    if (limitParam || paginatedFlag) {
      const lim = Math.max(1, Math.min(500, parseInt(limitParam || "50", 10) || 50));
      const page = Math.max(1, parseInt(pageParam || "1", 10) || 1);
      const start = (page - 1) * lim;
      const pageSlice = sorted.slice(start, start + lim).map(enrichInvoice);
      return ok({
        items: pageSlice,
        total: sorted.length,
        page,
        limit: lim,
        totalPages: Math.max(1, Math.ceil(sorted.length / lim)),
        summary
      });
    }

    return ok(sorted.map(enrichInvoice));
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const role = session?.user?.role;
    const normalizedRole = (role || "").toLowerCase().replace(/\s+/g, "");

    const body = await req.json();
    const payload = normalizeInvoicePayload(body);

    if (normalizedRole === "sales_user" || normalizedRole === "salesuser") {
      if (payload.type !== "sale" && payload.type !== "sale_return" && payload.type !== "pos") {
        return fail("Permission denied (Restricted invoice type)", 403);
      }
    }

    // Duplicate invoice prevention / Idempotency guard with in-flight mutex
    const invNoStr = payload.invoiceNo ? String(payload.invoiceNo).trim() : "";
    const lockKey = invNoStr && invNoStr !== "Auto-generated" && !invNoStr.startsWith("TEMP-")
      ? `${payload.type}:${invNoStr}`
      : "";

    if (lockKey && inFlightInvoiceSaves.has(lockKey)) {
      const existingInFlight = await inFlightInvoiceSaves.get(lockKey);
      console.warn(`[Duplicate Invoice Mutex] Coalesced concurrent request for ${invNoStr}.`);
      return ok(existingInFlight, 200);
    }

    const executeSave = async () => {
      if (invNoStr && invNoStr !== "Auto-generated" && !invNoStr.startsWith("TEMP-")) {
        let existing = await getInvoiceByNo(invNoStr);
        if (!existing) {
          // Cached fallback check across all invoices of this type in case Firestore indexed query lagged
          const allTyped = await getAllInvoices(payload.type ? String(payload.type) : undefined).catch(() => []);
          const normInv = invNoStr.toLowerCase();
          existing = allTyped.find(
            (i: any) =>
              String(i.invoiceNo || "").trim().toLowerCase() === normInv &&
              i.status !== "cancelled" &&
              i.status !== "Cancelled"
          ) || null;
        }
        if (existing) {
          const existingTime = new Date(existing.createdAt || existing.date || 0).getTime();
          const now = Date.now();
          if (Math.abs(now - existingTime) < 300000 || (existing.type === payload.type && Math.abs(Number(existing.totalAmount || 0) - Number(payload.totalAmount || 0)) < 0.01)) {
            console.warn(`[Duplicate Invoice Guard] Prevented double invoice save for ${invNoStr}. Returning existing record.`);
            return { record: existing, isDuplicate: true };
          }
        }
      }

      const row = await createInvoice(payload);
      try {
        await generateInvoiceJournalEntries(row);
      } catch (journalErr) {
        console.warn("Journal entry creation skipped or non-fatal error:", journalErr);
      }

      if (row.partyId) {
        try {
          await recalculatePartyBalance(row.partyId);
        } catch (balErr) {
          console.warn("recalculatePartyBalance error:", balErr);
        }
      }

      return { record: row, isDuplicate: false };
    };

    const savePromise = executeSave();
    if (lockKey) {
      inFlightInvoiceSaves.set(lockKey, savePromise.then(r => r.record));
    }

    try {
      const result = await savePromise;
      return ok(result.record, result.isDuplicate ? 200 : 201);
    } finally {
      if (lockKey) {
        inFlightInvoiceSaves.delete(lockKey);
      }
    }
  } catch (e) {
    return fail((e as Error).message);
  }
}
