import { offlineDB, GenericOfflineRecord, upsertRecordsByMongoId } from "@/lib/dexie";
import { syncPendingQueue, notifySyncStateChange } from "./syncManager";
import { compareInvoicesDesc } from "@/lib/invoiceSort";
import { computeOfflineDashboard } from "./offlineDashboard";
import { rankAndFilterCustomers } from "@/lib/partySearch";
import { isInvoiceFullyPaid } from "@/lib/invoicePayment";
import { generateOpId } from "@/lib/syncMetadata";

let isInterceptorInstalled = false;
let originalFetch: typeof window.fetch;

const SUPPORTED_TABLES: Record<string, string> = {
  invoices: "invoices",
  sales: "invoices",
  purchases: "invoices",
  parties: "parties",
  customers: "parties",
  vendors: "parties",
  items: "items",
  products: "items",
  cashreceipts: "cashreceipts",
  "cash-receipts": "cashreceipts",
  cashpayments: "cashpayments",
  "cash-payments": "cashpayments",
  bankreceipts: "bankreceipts",
  "bank-receipts": "bankreceipts",
  bankpayments: "bankpayments",
  "bank-payments": "bankpayments",
  journalentries: "journalentries",
  "journal-entries": "journalentries",
  accounts: "accounts",
  categories: "categories",
  banks: "banks",
  shopprofiles: "shopprofiles",
  shopprofile: "shopprofiles",
  "shop-profile": "shopprofiles",
  employees: "employees",
  units: "units",
  financialyears: "financialyears",
  "financial-years": "financialyears",
  openingbalances: "openingbalances",
  "opening-balances": "openingbalances",
  printformats: "printformats",
  "print-formats": "printformats",
  documentsettings: "documentsettings",
  "document-settings": "documentsettings",
  inventorysettings: "inventorysettings",
  "inventory-settings": "inventorysettings",
  otherincomes: "otherincomes",
  "other-incomes": "otherincomes",
  payrolls: "payrolls",
  salaryadvances: "salaryadvances",
  "salary-advances": "salaryadvances",
  salaryloans: "salaryloans",
  "salary-loans": "salaryloans",
  salarysettlements: "salarysettlements",
  "salary-settlements": "salarysettlements",
  messagelogs: "messagelogs",
  "message-logs": "messagelogs",
  locations: "locations",
  regions: "regions",
  jobs: "jobs",
  roles: "roles",
  users: "users"
};

function getTableNameFromUrl(urlStr: string): string | null {
  try {
    const url = new URL(urlStr, window.location.origin);
    const pathParts = url.pathname.replace(/^\/api\//, "").split("/");
    const primary = pathParts[0]?.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (primary && SUPPORTED_TABLES[primary]) {
      return SUPPORTED_TABLES[primary];
    }
    // Check aliases
    if (primary === "sales" || primary === "purchases") return "invoices";
  } catch {
    // ignore
  }
  return null;
}

function getModuleName(urlStr: string, body?: any): string {
  const lower = urlStr.toLowerCase();
  if (lower.includes("invoice")) {
    const type = body?.type || "";
    if (type.includes("purchase")) return "Purchase Invoice";
    if (type.includes("return")) return "Sale Return";
    return "Sale Invoice";
  }
  if (lower.includes("part")) {
    return body?.type === "Vendor" ? "Vendor Master" : "Customer Master";
  }
  if (lower.includes("item")) return "Item / Product";
  if (lower.includes("bankreceipt") || lower.includes("bank-receipt")) return "Bank Receipt";
  if (lower.includes("bankpayment") || lower.includes("bank-payment")) return "Bank Payment";
  if (lower.includes("cashreceipt") || lower.includes("cash-receipt")) return "Cash Receipt";
  if (lower.includes("cashpayment") || lower.includes("cash-payment")) return "Cash Payment";
  if (lower.includes("journal")) return "Journal Entry";
  return "General ERP Record";
}

/**
 * Enrich local invoices with party details so customer/vendor names are never blank
 */
async function enrichInvoicesWithParties(invoices: GenericOfflineRecord[]): Promise<GenericOfflineRecord[]> {
  try {
    const allParties = await offlineDB.parties.toArray();
    if (!allParties || allParties.length === 0) return invoices;
    const partyMap = new Map(allParties.map((p: any) => [String(p._id || p.id), p]));
    return invoices.map((inv: any) => {
      const rawPid = String(inv.partyId?._id || inv.partyId?.id || inv.partyId || inv.vendorId || inv.customerId || inv.party || "");
      const matchedParty = rawPid ? partyMap.get(rawPid) : null;
      const partyObj = matchedParty
        ? {
            _id: matchedParty._id || matchedParty.id,
            name: matchedParty.name,
            companyName: matchedParty.companyName || matchedParty.name,
            type: matchedParty.type,
            phone: matchedParty.phone,
            balance: matchedParty.balance
          }
        : (typeof inv.partyId === "object" && inv.partyId !== null ? inv.partyId : null);
      const resolvedPartyName = matchedParty?.companyName || matchedParty?.name || inv.partyName || inv.customerName || inv.vendorName || (partyObj?.companyName || partyObj?.name);
      return {
        ...inv,
        partyId: partyObj || inv.partyId,
        partyName: resolvedPartyName || inv.partyName,
        customerName: inv.customerName || resolvedPartyName,
        vendorName: inv.vendorName || resolvedPartyName
      };
    });
  } catch {
    return invoices;
  }
}

/**
 * Filter records in-memory matching searchParams (e.g. type=sale, partyId=...)
 */
function applyQueryFilters(records: GenericOfflineRecord[], searchParams: URLSearchParams, tableName: string): GenericOfflineRecord[] {
  let list = [...records];
  const typeParam = searchParams.get("type");
  const partyIdParam = searchParams.get("partyId");

  if (typeParam) {
    if (tableName === "invoices") {
      list = list.filter(r => String(r.type || "").toLowerCase() === typeParam.toLowerCase());
    } else if (tableName === "parties") {
      list = list.filter(r => String(r.type || "").toLowerCase() === typeParam.toLowerCase());
    } else if (tableName === "categories") {
      // Filter categories by type (customer, vendor) or categoryType (CUSTOMER, VENDOR, ITEM)
      const tp = typeParam.toLowerCase();
      list = list.filter(r => {
        const rType = String(r.type || "").toLowerCase();
        const rCatType = String(r.categoryType || "").toLowerCase();
        return rType === tp || rCatType === tp;
      });
    }
  }

  if (partyIdParam) {
    list = list.filter(r => {
      const p = String(r.partyId?._id || r.partyId?.id || r.partyId || "");
      return p === partyIdParam;
    });
  }

  if (tableName === "invoices") {
    list.sort(compareInvoicesDesc);
  }

  return list;
}

export function installOfflineFetchInterceptor(): void {
  if (typeof window === "undefined" || isInterceptorInstalled) return;

  originalFetch = window.fetch.bind(window);
  isInterceptorInstalled = true;

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    // 1. Pass through internal sync calls to avoid recursive interception
    const reqHeaders = new Headers(init?.headers || (typeof input === "object" && "headers" in input ? input.headers : {}));
    if (reqHeaders.get("X-Sync-Origin") === "background-sync") {
      return originalFetch(input, init);
    }

    // 2. Offline-aware NextAuth session interceptor
    if (urlStr.includes("/api/auth/session")) {
      if (typeof window !== "undefined") {
        if (navigator.onLine) {
          try {
            const netRes = await originalFetch(input, init);
            if (netRes.ok) {
              const clone = netRes.clone();
              clone.json().then((sessionData) => {
                if (sessionData && sessionData.user) {
                  localStorage.setItem("alhadid_last_auth_session", JSON.stringify(sessionData));
                }
              }).catch(() => {});
            }
            return netRes;
          } catch {
            // Network failure fallback
          }
        }
        const cachedSession = localStorage.getItem("alhadid_last_auth_session");
        if (cachedSession) {
          return new Response(cachedSession, {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        }
      }
      return originalFetch(input, init);
    }

    if (urlStr.includes("/api/auth/signout")) {
      if (typeof window !== "undefined") {
        localStorage.removeItem("alhadid_last_auth_session");
      }
      return originalFetch(input, init);
    }

    // 3. Offline-First Dashboard Engine
    if (urlStr.includes("/api/dashboard")) {
      const urlObj = new URL(urlStr, window.location.origin);
      const dateParam = urlObj.searchParams.get("date") || undefined;

      if (navigator.onLine) {
        try {
          const netRes = await originalFetch(input, init);
          if (netRes.ok) {
            const clone = netRes.clone();
            clone.json().then((json) => {
              if (json && json.ok) {
                localStorage.setItem("alhadid_last_dashboard", JSON.stringify(json.data));
              }
            }).catch(() => {});
            return netRes;
          }
        } catch {
          // Network failure fallback
        }
      }

      // Offline computation directly from Dexie
      const offlineDashboard = await computeOfflineDashboard(dateParam);
      if (offlineDashboard) {
        return new Response(JSON.stringify({ ok: true, data: offlineDashboard }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }

      const cached = localStorage.getItem("alhadid_last_dashboard");
      if (cached) {
        try {
          return new Response(JSON.stringify({ ok: true, data: JSON.parse(cached) }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        } catch {}
      }
    }

    // 4. Pass through non-ERP, auth, sync, and offline bridge requests untouched
    if (
      !urlStr.includes("/api/") ||
      urlStr.includes("/api/auth/") ||
      urlStr.includes("/api/sync/") ||
      urlStr.includes("/api/offline/")
    ) {
      return originalFetch(input, init);
    }

    const tableName = getTableNameFromUrl(urlStr);
    if (!tableName) {
      // Universal Safe Offline Fallback for non-table API endpoints (Reports, Expenses, Purchase/Sale Orders, etc.)
      if (navigator.onLine) {
        try {
          const netRes = await originalFetch(input, init);
          if (netRes.ok) {
            if (init?.method && init.method.toUpperCase() !== "GET") {
              setTimeout(() => syncPendingQueue(), 80);
            } else {
              const clone = netRes.clone();
              clone.json().then((json) => {
                if (json) {
                  localStorage.setItem(`alhadid_api_${urlStr}`, JSON.stringify(json));
                }
              }).catch(() => {});
            }
          }
          return netRes;
        } catch {
          // Fall through to offline cache
        }
      }

      // Offline or network error: return cached response if available
      const cached = localStorage.getItem(`alhadid_api_${urlStr}`);
      if (cached) {
        try {
          return new Response(cached, {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        } catch {}
      }

      // Safe fallback so no ERP page ever crashes offline
      return new Response(JSON.stringify({ ok: true, data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    const table = (offlineDB as any)[tableName];
    if (!table) {
      if (navigator.onLine) {
        return originalFetch(input, init);
      }
      return new Response(JSON.stringify({ ok: true, data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    const method = (init?.method || "GET").toUpperCase();
    const urlObj = new URL(urlStr, window.location.origin);

    // ==========================================
    // Special Route: /api/parties/search?q=...
    // Must NEVER be treated as a single-doc lookup for _id === "search"
    // ==========================================
    const pathSegments = urlObj.pathname.replace(/^\/api\//, "").split("/").filter(Boolean);
    if (method === "GET" && tableName === "parties" && pathSegments[1]?.toLowerCase() === "search") {
      const qParam = urlObj.searchParams.get("q") || "";
      if (navigator.onLine) {
        try {
          const netRes = await originalFetch(input, init);
          if (netRes.ok) return netRes;
        } catch {}
      }
      try {
        const localParties = await table.toArray();
        const ranked = rankAndFilterCustomers(localParties, qParam, 100);
        return new Response(JSON.stringify({ ok: true, data: ranked }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      } catch {
        return new Response(JSON.stringify({ ok: true, data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    // ==========================================
    // GET Single Document (e.g. /api/invoices/[id])
    // ==========================================
    const targetDocId = pathSegments.length > 1 ? decodeURIComponent(pathSegments[1]) : null;

    if (method === "GET" && targetDocId && targetDocId !== "undefined" && targetDocId !== "null") {
      try {
        const localDoc = await table.where("_id").equals(targetDocId).first() || 
                         await table.where("id").equals(targetDocId).first() || 
                         await table.get(targetDocId);

        // If online and (we don't have localDoc OR localDoc has no lines in invoices), fetch from network first
        const hasFullDetails = localDoc && (tableName !== "invoices" || (Array.isArray(localDoc.lines) && localDoc.lines.length > 0));

        if (navigator.onLine && !hasFullDetails) {
          try {
            const netRes = await originalFetch(input, init);
            if (netRes.ok) {
              const clone = netRes.clone();
              const json = await clone.json().catch(() => null);
              if (json && json.ok && json.data && !Array.isArray(json.data)) {
                await upsertRecordsByMongoId(table, [{ ...json.data, _id: targetDocId }], "SYNCED");
                return netRes;
              }
            }
          } catch {
            // fall through to localDoc
          }
        }

        if (localDoc) {
          let enrichedDoc = localDoc;
          if (tableName === "invoices") {
            const [singleEnriched] = await enrichInvoicesWithParties([localDoc]);
            enrichedDoc = singleEnriched || localDoc;
          }

          // Asynchronously update from network if online
          if (navigator.onLine) {
            originalFetch(input, init).then(async (netRes) => {
              if (netRes.ok) {
                const json = await netRes.clone().json().catch(() => null);
                if (json && json.data && !Array.isArray(json.data)) {
                  await upsertRecordsByMongoId(table, [{ ...json.data, _id: targetDocId }], "SYNCED");
                }
              }
            }).catch(() => {});
          }

          return new Response(JSON.stringify({ ok: true, data: enrichedDoc }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        }
      } catch (docErr) {
        console.warn(`IndexedDB single read error for ${tableName} id ${targetDocId}:`, docErr);
      }

      // If not found in local DB, fetch from remote
      try {
        const netRes = await originalFetch(input, init);
        if (netRes.ok) {
          const clone = netRes.clone();
          clone.json().then(async (json) => {
            if (json && json.data && !Array.isArray(json.data)) {
              await upsertRecordsByMongoId(table, [{ ...json.data, _id: targetDocId }], "SYNCED");
            }
          }).catch(() => {});
        }
        return netRes;
      } catch {
        return new Response(JSON.stringify({ ok: false, message: "Not found" }), {
          status: 404,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    // ==========================================
    // GET Collection: Online-first for paginated queries, offline-resilient fallback
    // ==========================================
    if (method === "GET") {
      const isPaginated = urlObj.searchParams.get("paginated") === "1" || urlObj.searchParams.has("limit");
      const searchQ = (urlObj.searchParams.get("search") || "").toLowerCase().trim();
      const statusQ = (urlObj.searchParams.get("status") || "").toLowerCase().trim();
      const dateQ = urlObj.searchParams.get("date") || "";

      const buildOfflineResponse = async () => {
        let localRecords = await table.toArray();
        if (tableName === "invoices") {
          localRecords = await enrichInvoicesWithParties(localRecords);
        }
        let filtered = applyQueryFilters(localRecords, urlObj.searchParams, tableName);

        if (isPaginated && tableName === "invoices") {
          const summary = {
            totalCount: filtered.length,
            paidCount: filtered.filter(isInvoiceFullyPaid).length,
            postedCount: filtered.filter((i: any) => String(i.status || "").toLowerCase() === "posted").length,
            draftCount: filtered.filter((i: any) => String(i.status || "").toLowerCase() === "draft").length,
          };
          if (statusQ) {
            if (statusQ === "paid") {
              filtered = filtered.filter(isInvoiceFullyPaid);
            } else {
              filtered = filtered.filter((r: any) => String(r.status || "").toLowerCase() === statusQ);
            }
          }
          if (dateQ) {
            const targetDay = dateQ.slice(0, 10);
            filtered = filtered.filter((r: any) => String(r.date || r.createdAt || "").slice(0, 10) === targetDay);
          }
          if (searchQ) {
            filtered = filtered.filter((r: any) => {
              const invNo = String(r.invoiceNo || "").toLowerCase();
              const cust = String(r.partyId?.companyName || r.partyId?.name || r.partyName || r.customerName || "").toLowerCase();
              const ref = String(r.reference || "").toLowerCase();
              const reg = String(r.regNo || "").toLowerCase();
              return invNo.includes(searchQ) || cust.includes(searchQ) || ref.includes(searchQ) || reg.includes(searchQ);
            });
          }
          const lim = Math.max(1, Math.min(500, parseInt(urlObj.searchParams.get("limit") || "50", 10) || 50));
          const page = Math.max(1, parseInt(urlObj.searchParams.get("page") || "1", 10) || 1);
          const start = (page - 1) * lim;
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                items: filtered.slice(start, start + lim),
                total: filtered.length,
                page,
                limit: lim,
                totalPages: Math.max(1, Math.ceil(filtered.length / lim)),
                summary
              }
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        return new Response(JSON.stringify({ ok: true, data: filtered }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      };

      // When online and requesting paginated/search view, go network-first so canonical server pagination & fresh cloud docs are returned
      if (navigator.onLine && isPaginated) {
        try {
          const netRes = await originalFetch(input, init);
          if (netRes.ok) return netRes;
        } catch {}
        return buildOfflineResponse();
      }

      try {
        const localCount = await table.count();
        if (localCount > 0) {
          // Asynchronously update local cache from network if online (Stale-While-Revalidate)
          if (navigator.onLine) {
            originalFetch(input, init).then(async (netRes) => {
              if (netRes.ok) {
                const json = await netRes.clone().json().catch(() => null);
                const list = Array.isArray(json?.data) ? json.data : (Array.isArray(json?.data?.items) ? json.data.items : null);
                if (list) {
                  for (const remoteDoc of list) {
                    const docId = String(remoteDoc._id || remoteDoc.id || "");
                    if (!docId) continue;
                    // Remove any orphan loc_ duplicate for the same invoiceNo
                    if (tableName === "invoices" && remoteDoc.invoiceNo) {
                      const allLocalWithNo = await table.where("invoiceNo").equals(remoteDoc.invoiceNo).toArray().catch(() => []);
                      for (const dup of allLocalWithNo) {
                        if (String(dup._id || "").startsWith("loc_") && dup.id) {
                          await table.delete(dup.id);
                        }
                      }
                    }
                    const existing = await table.where("_id").equals(docId).first();
                    if (!existing || existing.syncStatus !== "PENDING") {
                      await upsertRecordsByMongoId(table, [{ ...remoteDoc, _id: docId }], "SYNCED");
                    }
                  }
                }
              }
            }).catch(() => {});
          }

          return buildOfflineResponse();
        }
      } catch (readErr) {
        console.warn(`IndexedDB read error for ${tableName}:`, readErr);
      }

      // If local DB is empty, fetch from remote and cache to IndexedDB
      try {
        const netRes = await originalFetch(input, init);
        if (netRes.ok) {
          const clone = netRes.clone();
          clone.json().then(async (json) => {
            const list = Array.isArray(json?.data) ? json.data : (Array.isArray(json?.data?.items) ? json.data.items : null);
            if (list) {
              const nonPending = list.filter((d: any) => Boolean(d?._id || d?.id));
              await upsertRecordsByMongoId(table, nonPending, "SYNCED").catch(() => {});
            }
          }).catch(() => {});
        }
        return netRes;
      } catch {
        return buildOfflineResponse();
      }
    }

    // ==========================================
    // POST: Online-first write (zero loc_ duplicate / sync race), offline queue fallback
    // ==========================================
    if (method === "POST") {
      let body: any = {};
      try {
        if (typeof init?.body === "string") {
          body = JSON.parse(init.body);
        }
      } catch {
        body = {};
      }

      if (navigator.onLine) {
        try {
          const netRes = await originalFetch(input, init);
          if (netRes.ok) {
            const json = await netRes.clone().json().catch(() => null);
            const serverDoc = json?.data;
            const serverId = serverDoc ? String(serverDoc._id || serverDoc.id || "") : "";
            if (serverDoc && serverId) {
              try {
                if (tableName === "invoices" && serverDoc.invoiceNo) {
                  const dups = await table.where("invoiceNo").equals(serverDoc.invoiceNo).toArray().catch(() => []);
                  for (const d of dups) {
                    if (String(d._id || "") !== serverId && d.id) {
                      await table.delete(d.id);
                    }
                  }
                }
                await upsertRecordsByMongoId(table, [{ ...serverDoc, _id: serverId }], "SYNCED");
              } catch {}
            }
            setTimeout(() => syncPendingQueue(), 80);
          }
          return netRes;
        } catch {
          // Network failure -> fall through cleanly to offline IndexedDB + syncQueue
        }
      }

      // Offline fallback: dedupe pending CREATE by invoiceNo / voucherNo / receiptNumber so retries never queue twice
      const nowIso = new Date().toISOString();
      const docKeyField =
        tableName === "invoices" ? "invoiceNo"
        : (tableName === "cashreceipts" || tableName === "bankreceipts") ? (body.receiptNumber ? "receiptNumber" : "voucherNo")
        : (tableName === "cashpayments" || tableName === "bankpayments") ? "voucherNo"
        : null;
      const docKeyVal = docKeyField ? String(body[docKeyField] || "").trim() : "";

      if (docKeyField && docKeyVal && docKeyVal !== "Auto-generated" && !docKeyVal.startsWith("TEMP-")) {
        const existingPending = await offlineDB.syncQueue
          .where("status")
          .equals("PENDING")
          .toArray()
          .catch(() => []);
        const normKey = docKeyVal.toLowerCase();
        const dupQueue = existingPending.find(
          (q) =>
            q.operation === "CREATE" &&
            q.endpoint === urlStr &&
            String(q.payload?.[docKeyField] || q.payload?.receiptNumber || q.payload?.voucherNo || "").trim().toLowerCase() === normKey
        );
        if (dupQueue && dupQueue.payload) {
          return new Response(JSON.stringify({ ok: true, success: true, data: dupQueue.payload }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        }
      }

      const localId = body._id || body.id || `loc_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      const localDoc: GenericOfflineRecord = {
        ...body,
        _id: localId,
        opId: body.opId || generateOpId("off"),
        createdAt: body.createdAt || nowIso,
        updatedAt: nowIso,
        syncStatus: "PENDING"
      };

      try {
        await upsertRecordsByMongoId(table, [localDoc], "PENDING");

        await offlineDB.syncQueue.add({
          localId,
          module: getModuleName(urlStr, body),
          type: String(body.type || "record"),
          operation: "CREATE",
          endpoint: urlStr,
          payload: localDoc,
          status: "PENDING",
          retryCount: 0,
          createdAt: nowIso
        });

        notifySyncStateChange();

        if (navigator.onLine) {
          setTimeout(() => syncPendingQueue(), 50);
        }

        return new Response(JSON.stringify({ ok: true, success: true, data: localDoc }), {
          status: 201,
          headers: { "Content-Type": "application/json" }
        });
      } catch (err: any) {
        console.error("Local DB POST failed:", err);
        return originalFetch(input, init);
      }
    }

    // ==========================================
    // PUT: Online-first update, offline queue fallback
    // ==========================================
    if (method === "PUT") {
      let body: any = {};
      try {
        if (typeof init?.body === "string") {
          body = JSON.parse(init.body);
        }
      } catch {
        body = {};
      }

      const pathParts = urlObj.pathname.split("/");
      const targetId = pathParts[pathParts.length - 1] || body._id || body.id;

      if (navigator.onLine) {
        try {
          const netRes = await originalFetch(input, init);
          if (netRes.ok) {
            const json = await netRes.clone().json().catch(() => null);
            const serverDoc = json?.data;
            const serverId = serverDoc ? String(serverDoc._id || serverDoc.id || targetId || "") : "";
            if (serverDoc && serverId) {
              await upsertRecordsByMongoId(table, [{ ...serverDoc, _id: serverId }], "SYNCED").catch(() => {});
            }
            setTimeout(() => syncPendingQueue(), 80);
          }
          return netRes;
        } catch {}
      }

      const nowIso = new Date().toISOString();
      if (targetId) {
        try {
          const existing = await table.where("_id").equals(targetId).first();
          const updatedDoc: GenericOfflineRecord = {
            ...(existing || {}),
            ...body,
            _id: targetId,
            opId: body.opId || generateOpId("upd"),
            _baseUpdatedAt: existing?.updatedAt || null,
            updatedAt: nowIso,
            syncStatus: "PENDING"
          };

          await upsertRecordsByMongoId(table, [updatedDoc], "PENDING");

          await offlineDB.syncQueue.add({
            localId: targetId,
            module: getModuleName(urlStr, body),
            type: String(body.type || existing?.type || "record"),
            operation: "UPDATE",
            endpoint: urlStr,
            payload: updatedDoc,
            status: "PENDING",
            retryCount: 0,
            createdAt: nowIso
          });

          notifySyncStateChange();

          if (navigator.onLine) {
            setTimeout(() => syncPendingQueue(), 50);
          }

          return new Response(JSON.stringify({ ok: true, success: true, data: updatedDoc }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        } catch (err) {
          console.error("Local DB PUT failed:", err);
        }
      }

      return originalFetch(input, init);
    }

    // ==========================================
    // DELETE: Online-first delete, offline queue fallback
    // ==========================================
    if (method === "DELETE") {
      const pathParts = urlObj.pathname.split("/");
      const targetId = pathParts[pathParts.length - 1];

      if (navigator.onLine) {
        try {
          const netRes = await originalFetch(input, init);
          if (netRes.ok && targetId) {
            const existing = await table.where("_id").equals(targetId).first().catch(() => null);
            if (existing && existing.id) {
              await table.delete(existing.id).catch(() => {});
            }
            setTimeout(() => syncPendingQueue(), 80);
          }
          return netRes;
        } catch {}
      }

      const nowIso = new Date().toISOString();
      if (targetId) {
        try {
          const existing = await table.where("_id").equals(targetId).first();
          if (existing && existing.id) {
            await table.delete(existing.id);
          }

          await offlineDB.syncQueue.add({
            localId: targetId,
            module: getModuleName(urlStr),
            type: String(existing?.type || "record"),
            operation: "DELETE",
            endpoint: urlStr,
            payload: { _id: targetId },
            status: "PENDING",
            retryCount: 0,
            createdAt: nowIso
          });

          notifySyncStateChange();

          if (navigator.onLine) {
            setTimeout(() => syncPendingQueue(), 50);
          }

          return new Response(JSON.stringify({ ok: true, success: true, id: targetId }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        } catch (err) {
          console.error("Local DB DELETE failed:", err);
        }
      }

      return originalFetch(input, init);
    }

    return originalFetch(input, init);
  };
}
