/**
 * Al Hadeed Traders ERP - Production Service Worker v5
 * Complete Offline-First Caching for ALL 106+ Sidebar Pages, Next.js 14 App Router, RSC, Static Assets & Navigation
 */

const CACHE_VERSION = "v5";
const STATIC_CACHE = `alhadid-static-${CACHE_VERSION}`;
const DYNAMIC_CACHE = `alhadid-dynamic-${CACHE_VERSION}`;
const RSC_CACHE = `alhadid-rsc-${CACHE_VERSION}`;

// Complete catalog of all 106+ sidebar and application routes
const PRECACHE_ROUTES = [
  "/",
  "/dashboard",
  "/manifest.json",
  "/manifest.webmanifest",
  "/logo.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-192.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/al_hadeed_traders_logo.png",
  "/ai-studio",
  "/settings",
  "/settings/company",
  "/settings/users",
  "/settings/financial-year",
  "/settings/documents",
  "/settings/print-formats",
  "/settings/inventory-movement",
  "/settings/backup",
  "/settings/sync-status",
  "/settings/wipe-data",
  "/maintain",
  "/maintain/accounts",
  "/maintain/customer-balances",
  "/maintain/vendors",
  "/maintain/banks",
  "/maintain/items",
  "/inventory/chart",
  "/maintain/locations",
  "/maintain/employees",
  "/maintain/regions",
  "/maintain/opening-balances",
  "/maintain/import-templates",
  "/maintain/units",
  "/purchases",
  "/purchases/purchase-order",
  "/purchases/goods-receipt",
  "/purchases/purchase-invoice",
  "/purchases/purchase-return",
  "/purchases/non-tax-purchase-invoice",
  "/purchases/non-tax-purchase-return",
  "/sales",
  "/sales/quotation",
  "/sales/sale-order",
  "/sales/delivery-challan",
  "/sales/sale-invoice",
  "/sales/sale-return",
  "/sales/non-tax-sale-invoice",
  "/sales/non-tax-sale-return",
  "/sales/pos-counter-sale",
  "/receipts",
  "/receipts/cash-receipt",
  "/receipts/bank-receipt",
  "/receipts/other-income",
  "/payments",
  "/payments/cash-payment",
  "/payments/bank-payment",
  "/journal",
  "/salary",
  "/salary/staff-salary",
  "/salary/advance",
  "/salary/loan",
  "/salary/payroll-run",
  "/salary/final-settlement",
  "/reports",
  "/reports/main",
  "/reports/main/journal",
  "/reports/main/print-vouchers",
  "/reports/main/serial-tracking",
  "/reports/main/po-tracking",
  "/reports/main/so-tracking",
  "/reports/main/draft-report",
  "/reports/purchase",
  "/reports/purchase/summary",
  "/reports/purchase/register",
  "/reports/purchase/party-summary",
  "/reports/purchase/vendor-payments",
  "/reports/purchase/activity",
  "/reports/purchase/item-analysis",
  "/reports/purchase/payable-aging",
  "/reports/purchase/vendor-balances",
  "/reports/sales",
  "/reports/sales/summary",
  "/reports/sales/register",
  "/reports/sales/pos-sales",
  "/reports/sales/party-summary",
  "/reports/sales/collection-report",
  "/reports/sales/activity",
  "/reports/sales/item-analysis",
  "/reports/sales/ar-aging",
  "/reports/sales/salesperson-performance",
  "/reports/sales/salesman-incentive",
  "/reports/sales/item-profit-loss",
  "/reports/sales/invoice-profit-loss",
  "/reports/sales/customer-balances",
  "/reports/sales/sales-intelligence",
  "/reports/sales/operational-metrics",
  "/reports/inventory",
  "/reports/inventory/ledger",
  "/reports/inventory/balances",
  "/reports/inventory/low-stock",
  "/reports/inventory/intelligence",
  "/reports/financial",
  "/reports/financial/ledger",
  "/reports/financial/trial-balance",
  "/reports/financial/profit-loss",
  "/reports/financial/balance-sheet",
  "/reports/financial/cash-flow",
  "/reports/financial/tax-reports",
  "/reports/financial/health",
  "/reports/financial/cash-management",
  "/reports/salary",
  "/reports/salary/register",
  "/reports/salary/loan-advance",
  "/whatsapp",
  "/maintain/customers",
  "/maintain/suppliers",
  "/sync-status"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      // 1. Cache static assets and HTML pages
      await Promise.allSettled(
        PRECACHE_ROUTES.map((url) =>
          cache.add(url).catch((err) => {
            console.warn(`[Service Worker] Pre-cache item failed for: ${url}`, err);
          })
        )
      );

      // 2. Pre-cache RSC payloads for instant offline SPA client navigation
      const rscCache = await caches.open(RSC_CACHE);
      await Promise.allSettled(
        PRECACHE_ROUTES.filter((r) => !r.includes(".")).map((route) =>
          fetch(route, { headers: { RSC: "1" } })
            .then((res) => {
              if (res.ok) {
                return rscCache.put(`${route}?_rsc=fallback`, res);
              }
            })
            .catch(() => {})
        )
      );
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (![STATIC_CACHE, DYNAMIC_CACHE, RSC_CACHE].includes(key)) {
            console.log(`[Service Worker] Purging old cache: ${key}`);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Only intercept GET requests (writes are handled client-side by Dexie)
  if (request.method !== "GET") {
    return;
  }

  // Pass through cross-origin requests or browser extensions
  if (url.origin !== self.location.origin) {
    return;
  }

  // Bypass API requests so client-side Dexie interceptor handles them directly
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // =========================================================================
  // 1. Next.js App Router RSC (React Server Component) requests for links
  // =========================================================================
  const isRSC =
    request.headers.get("RSC") === "1" ||
    url.searchParams.has("_rsc") ||
    (request.headers.get("accept") && request.headers.get("accept").includes("text/x-component"));

  if (isRSC) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(RSC_CACHE).then((cache) => {
              cache.put(request, clone);
              cache.put(`${url.pathname}?_rsc=fallback`, networkResponse.clone());
            });
          }
          return networkResponse;
        })
        .catch(async () => {
          // Offline fallback for RSC link transition
          const exactMatch = await caches.match(request);
          if (exactMatch) return exactMatch;

          const pathMatch = await caches.match(`${url.pathname}?_rsc=fallback`);
          if (pathMatch) return pathMatch;

          // Generic App Shell RSC fallback
          const shellRSC =
            (await caches.match("/dashboard?_rsc=fallback")) ||
            (await caches.match("/sales/sale-invoice?_rsc=fallback")) ||
            (await caches.match("/?_rsc=fallback"));

          if (shellRSC) return shellRSC;

          return new Response("", {
            status: 200,
            headers: { "Content-Type": "text/x-component" }
          });
        })
    );
    return;
  }

  // =========================================================================
  // 2. Navigation requests (HTML Pages & Refresh / F5)
  // =========================================================================
  const isNavigate =
    request.mode === "navigate" ||
    (request.headers.get("accept") && request.headers.get("accept").includes("text/html"));

  if (isNavigate) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(DYNAMIC_CACHE).then((cache) => {
              cache.put(request, clone);
              cache.put(url.pathname, networkResponse.clone());
            });
          }
          return networkResponse;
        })
        .catch(async () => {
          // Offline / Network Error: serve cached page
          const cachedPage = (await caches.match(request)) || (await caches.match(url.pathname));
          if (cachedPage) {
            return cachedPage;
          }

          // Fallback to real cached App Shell so client React and Dexie boot smoothly
          const appShell =
            (await caches.match("/dashboard")) ||
            (await caches.match("/sales/sale-invoice")) ||
            (await caches.match("/sales/non-tax-sale-invoice")) ||
            (await caches.match("/"));

          if (appShell) {
            return appShell;
          }

          return new Response(
            `<!DOCTYPE html>
            <html lang="en">
            <head>
              <meta charset="UTF-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
              <title>Al Hadeed Traders ERP</title>
              <script>window.location.reload();</script>
            </head>
            <body style="background:#0f172a;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;font-family:sans-serif;">
              <p>Loading Al Hadeed Traders ERP (Offline Mode)...</p>
            </body>
            </html>`,
            {
              headers: { "Content-Type": "text/html" }
            }
          );
        })
    );
    return;
  }

  // =========================================================================
  // 3. Static Assets: JS chunks, CSS, fonts, icons, images -> Stale-While-Revalidate
  // =========================================================================
  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.match(/\.(png|jpg|jpeg|svg|gif|ico|webp|woff2|woff|ttf|css|js)$/);

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        const fetchPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const clone = networkResponse.clone();
              caches.open(STATIC_CACHE).then((cache) => {
                cache.put(request, clone);
              });
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);

        return cachedResponse || fetchPromise;
      })
    );
    return;
  }
});
