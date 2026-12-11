import {
  getDocuments,
  getDocumentById,
  createDocument,
  updateDocument,
  deleteDocument,
  where,
  orderBy,
  limit,
} from "./genericRepository";
import { compareInvoicesDesc } from "@/lib/invoiceSort";
import { isInvoiceFullyPaid } from "@/lib/invoicePayment";

const COLLECTION = "invoices";

export async function getAllInvoices(type?: string) {
  const all = await getDocuments(COLLECTION);
  if (type) {
    return all.filter((inv: any) => inv.type === type);
  }
  return all;
}

export async function getInvoicesPaginated(options: {
  type?: string;
  partyId?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
  search?: string;
  page?: number;
  limit?: number;
}) {
  const {
    type,
    partyId,
    status,
    fromDate,
    toDate,
    search,
    page = 1,
    limit: pageLimit = 50,
  } = options;

  // Use cached collection + fast filtered slicing so status summaries & search remain 100% consistent
  let rows = await getAllInvoices(type);

  // Compute global counts for this invoice type BEFORE search/status narrowing
  const summary = {
    totalCount: rows.length,
    paidCount: rows.filter(isInvoiceFullyPaid).length,
    postedCount: rows.filter((i: any) => String(i.status || "").toLowerCase() === "posted").length,
    draftCount: rows.filter((i: any) => String(i.status || "").toLowerCase() === "draft").length,
  };

  if (partyId) {
    rows = rows.filter(
      (r: any) => String(r.partyId?._id || r.partyId?.id || r.partyId) === String(partyId)
    );
  }

  if (status) {
    const sLower = status.toLowerCase();
    if (sLower === "paid") {
      rows = rows.filter(isInvoiceFullyPaid);
    } else {
      rows = rows.filter((r: any) => String(r.status || "").toLowerCase() === sLower);
    }
  }

  if (fromDate || toDate) {
    const fromTime = fromDate ? new Date(fromDate).setHours(0, 0, 0, 0) : 0;
    const toTime = toDate ? new Date(toDate).setHours(23, 59, 59, 999) : Infinity;
    rows = rows.filter((r: any) => {
      const t = new Date(r.date || r.createdAt || 0).getTime();
      return t >= fromTime && t <= toTime;
    });
  }

  if (search && search.trim()) {
    const q = search.toLowerCase().trim();
    rows = rows.filter((r: any) => {
      const invNo = String(r.invoiceNo || r.serialNo || "").toLowerCase();
      const party = String(
        (typeof r.partyId === "object" ? r.partyId?.companyName || r.partyId?.name : "") ||
          r.partyName ||
          r.customerName ||
          r.vendorName ||
          ""
      ).toLowerCase();
      const ref = String(r.reference || "").toLowerCase();
      const reg = String(r.regNo || "").toLowerCase();
      return invNo.includes(q) || party.includes(q) || ref.includes(q) || reg.includes(q);
    });
  }

  const sorted = [...rows].sort(compareInvoicesDesc);
  const safeLimit = Math.max(1, Math.min(500, pageLimit));
  const safePage = Math.max(1, page);
  const start = (safePage - 1) * safeLimit;
  const items = sorted.slice(start, start + safeLimit);

  return {
    items,
    total: sorted.length,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(sorted.length / safeLimit)),
    summary,
  };
}

export async function getRecentInvoicesDirect(type: string, maxRows = 100) {
  return getDocuments(COLLECTION, [
    where("type", "==", type),
    orderBy("date", "desc"),
    limit(maxRows),
  ]);
}

export async function getInvoiceById(id: string) {
  return getDocumentById(COLLECTION, id);
}

export async function getInvoiceByNo(invoiceNo: string) {
  const cached = await getDocuments(COLLECTION, [where("invoiceNo", "==", invoiceNo), limit(1)]);
  return cached[0] || null;
}

export async function createInvoice(data: any) {
  return createDocument(COLLECTION, data);
}

export async function updateInvoice(id: string, data: any) {
  return updateDocument(COLLECTION, id, data);
}

export async function deleteInvoice(id: string) {
  return deleteDocument(COLLECTION, id);
}
