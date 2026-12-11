import fs from "fs";
import path from "path";
import os from "os";
import assert from "node:assert/strict";
import { fileURLToPath } from "url";
import { spawn, spawnSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, "..");
const RELEASE_DIR = path.join(DESKTOP_DIR, "release");
const SETUP_EXE = path.join(RELEASE_DIR, "Al-Hadeed-Traders-Setup.exe");
const UNPACKED_EXE = path.join(RELEASE_DIR, "win-unpacked", "Al Hadeed Traders.exe");

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function scanDirectoryForLeakedSecrets(dir) {
  const patterns = [
    { label: "Actual PEM Private Key Body", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\\n|\r|\n)[A-Za-z0-9+/=]{16,}/ },
    { label: "Firebase Admin Private Key Body", regex: /MIIEvQIBADAN|firebase-adminsdk-fbsvc/ },
    { label: "WhatsApp Token", regex: /EAAXuHlIcM/ },
    { label: "MongoDB Atlas URI", regex: /mongodb\+srv:\/\// },
    { label: "Dev NEXTAUTH_SECRET", regex: /mysupersecretkey123/ },
  ];

  const violations = [];
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) {
        if (/^\.env(\.|$)/i.test(ent.name)) violations.push(`Env file leaked: ${full}`);
        if (/\.(js|mjs|cjs|json|txt|html)$/i.test(ent.name)) {
          const st = fs.statSync(full);
          if (st.size > 15 * 1024 * 1024) continue;
          const content = fs.readFileSync(full, "utf8");
          for (const p of patterns) {
            if (p.regex.test(content)) violations.push(`${p.label} in ${full}`);
          }
        }
      }
    }
  };
  walk(dir);
  return violations;
}

class CookieClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }
  get cookieHeader() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
  updateCookies(res) {
    const setCookies = typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")] : []);
    for (const raw of setCookies) {
      const firstPart = raw.split(";")[0];
      const eqIdx = firstPart.indexOf("=");
      if (eqIdx > 0) {
        const name = firstPart.slice(0, eqIdx).trim();
        const val = firstPart.slice(eqIdx + 1).trim();
        if (val) this.cookies.set(name, val);
      }
    }
  }
  async fetch(urlPath, opts = {}) {
    const headers = new Headers(opts.headers || {});
    if (this.cookieHeader) headers.set("cookie", this.cookieHeader);
    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      ...opts,
      headers,
      redirect: opts.redirect || "manual",
    });
    this.updateCookies(res);
    return res;
  }
}

async function launchElectronAndWaitReady(exePath, userDataDir) {
  const statusFile = path.join(userDataDir, "runtime-status.json");
  if (fs.existsSync(statusFile)) fs.unlinkSync(statusFile);

  const proc = spawn(exePath, [`--user-data-dir=${userDataDir}`], {
    detached: false,
    stdio: "ignore",
    windowsHide: true,
  });

  const start = Date.now();
  while (Date.now() - start < 40000) {
    if (fs.existsSync(statusFile)) {
      try {
        const status = JSON.parse(fs.readFileSync(statusFile, "utf8"));
        if (status?.port) {
          // Wait for HTTP /login 200
          const res = await fetch(`http://127.0.0.1:${status.port}/login`).catch(() => null);
          if (res && res.ok) {
            return { proc, status };
          }
        }
      } catch {}
    }
    await sleep(300);
  }
  try {
    spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { windowsHide: true });
  } catch {}
  throw new Error("Timed out waiting for packaged Electron EXE server readiness.");
}

async function stopElectronProcess(proc, serverPid, exeDir) {
  for (const pid of [serverPid, proc?.pid].filter(Boolean)) {
    try {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    } catch {}
  }
  if (exeDir && process.platform === "win32") {
    try {
      const escaped = exeDir.replace(/'/g, "''");
      spawnSync("powershell", [
        "-NoProfile",
        "-Command",
        `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${escaped}*' -or $_.CommandLine -like '*${escaped}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
      ], { windowsHide: true });
    } catch {}
  }
  await sleep(1200);
}

async function loginOffline(client, username = "superadmin", password = "superadmin") {
  client.cookies.clear();
  const csrfRes = await client.fetch("/api/auth/csrf");
  assert.equal(csrfRes.status, 200, "CSRF endpoint should return 200 offline");
  const { csrfToken } = await csrfRes.json();
  assert.ok(csrfToken, "CSRF token should be returned");

  const body = new URLSearchParams({
    username,
    password,
    csrfToken,
    json: "true",
  });
  const loginRes = await client.fetch("/api/auth/callback/credentials", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  assert.ok(loginRes.status === 200 || loginRes.status === 302, `Expected login success, got ${loginRes.status}`);

  const sessRes = await client.fetch("/api/auth/session");
  assert.equal(sessRes.status, 200);
  const sess = await sessRes.json();
  assert.ok(sess?.user?.name, `Offline NextAuth session must authenticate ${username} cleanly`);
  return sess;
}

async function main() {
  console.log("=== 1. Verify Installer & Packaged EXE Artifacts ===");
  assert.ok(fs.existsSync(SETUP_EXE), `Missing setup installer: ${SETUP_EXE}`);
  assert.ok(fs.existsSync(UNPACKED_EXE), `Missing unpacked EXE: ${UNPACKED_EXE}`);
  const setupStat = fs.statSync(SETUP_EXE);
  console.log(`PASS: Installer verified (${SETUP_EXE}, ${(setupStat.size / (1024 * 1024)).toFixed(2)} MB)`);

  console.log("\n=== 2. Verify Zero Leaked Admin Keys / Secrets Inside Packaged Runtime ===");
  const packedRuntimeDir = path.join(RELEASE_DIR, "win-unpacked", "resources", "runtime");
  assert.ok(fs.existsSync(path.join(packedRuntimeDir, "server.js")), "Packaged server.js must exist in resources/runtime");
  const secretViolations = scanDirectoryForLeakedSecrets(packedRuntimeDir);
  assert.equal(secretViolations.length, 0, `Secret leak detected: ${secretViolations.join("; ")}`);
  console.log("PASS: Packaged desktop EXE contains zero Firebase Admin private keys or cloud secrets");

  const tempInstallDir = path.join(os.tmpdir(), `alhadid-install-test-${Date.now()}`);
  const tempUserDataDir = path.join(os.tmpdir(), `alhadid-userdata-test-${Date.now()}`);
  fs.mkdirSync(tempUserDataDir, { recursive: true });

  let installedExe = UNPACKED_EXE;
  let installedExeDir = path.dirname(UNPACKED_EXE);
  let didTestSilentInstall = false;

  try {
    console.log("\n=== 3. Verify Silent NSIS Installer Execution ===");
    const liveProcCheck = spawnSync(
      "powershell",
      ["-NoProfile", "-Command", "@(Get-Process 'Al Hadeed Traders' -ErrorAction SilentlyContinue).Count"],
      { windowsHide: true, encoding: "utf8" }
    );
    const liveCount = parseInt(String(liveProcCheck.stdout || "0").trim(), 10) || 0;
    if (liveCount > 0) {
      console.log(
        `SKIP: Live 'Al Hadeed Traders.exe' (${liveCount} process(es)) is currently open by user on host; skipping destructive NSIS /S close-app check to preserve active user session. Running E2E against ${UNPACKED_EXE}.`
      );
      assert.ok(fs.existsSync(path.join(RELEASE_DIR, "latest.yml")), "release/latest.yml must exist");
      assert.ok(fs.existsSync(path.join(RELEASE_DIR, "Al-Hadeed-Traders-Setup.exe.blockmap")), "release blockmap must exist");
      assert.ok(fs.existsSync(path.join(RELEASE_DIR, "win-unpacked", "resources", "app-update.yml")), "win-unpacked app-update.yml must exist");
    } else {
      const installRes = spawnSync(SETUP_EXE, ["/S", `/D=${tempInstallDir}`], { windowsHide: true, timeout: 120000 });
      assert.equal(installRes.status, 0, `NSIS installer exited with code ${installRes.status}`);
      const candidateExe = path.join(tempInstallDir, "Al Hadeed Traders.exe");
      assert.ok(fs.existsSync(candidateExe), `Installed EXE not found at ${candidateExe}`);
      assert.ok(fs.existsSync(path.join(tempInstallDir, "resources", "runtime", "server.js")), "Installed runtime/server.js missing");
      installedExe = candidateExe;
      installedExeDir = tempInstallDir;
      didTestSilentInstall = true;
      console.log(`PASS: Silent NSIS installation succeeded into isolated folder (${tempInstallDir})`);
    }

    console.log("\n=== 4. Verify First Offline Launch, Login, Dashboard, Search, Reports & Write Persistence ===");
    const launch1 = await launchElectronAndWaitReady(installedExe, tempUserDataDir);
    const baseUrl1 = `http://127.0.0.1:${launch1.status.port}`;
    console.log(`PASS: Packaged EXE launched offline immediately on ${baseUrl1} (PID ${launch1.proc.pid})`);

    try {
      const client = new CookieClient(baseUrl1);

      // Verify auth protection before login (middleware redirects unauthenticated requests to /login or returns 401)
      const unauthDash = await fetch(`${baseUrl1}/api/dashboard`, { redirect: "manual" });
      assert.ok(
        unauthDash.status === 401 || unauthDash.status === 307 || unauthDash.status === 302,
        `Security rule preserved: unauthenticated /api/dashboard returned ${unauthDash.status}`
      );
      if (unauthDash.status === 307 || unauthDash.status === 302) {
        const loc = unauthDash.headers.get("location") || "";
        assert.ok(loc.includes("/login") || loc.includes("/api/auth/signin"), `Expected auth redirect, got ${loc}`);
      }

      // Offline login
      const session = await loginOffline(client);
      console.log(`PASS: Offline authentication succeeded as ${session.user.name} (${session.user.role})`);

      // Verify /api/diag reports offline-local-mode cleanly
      const diagRes = await client.fetch("/api/diag");
      assert.equal(diagRes.status, 200);
      const diagJson = await diagRes.json();
      assert.equal(diagJson.firestoreConnection, "offline-local-mode");
      assert.equal(diagJson.collections?.invoices, 2909, "Dec 7 backup invoices count must be 2909");
      assert.equal(diagJson.collections?.items, 318, "Dec 7 backup items count must be 318");
      assert.equal(diagJson.collections?.parties, 132, "Dec 7 backup parties count must be 132");
      assert.equal(diagJson.collections?.journalentries, 8261, "Dec 7 backup journalentries count must be 8261");
      console.log(`PASS: /api/diag verified Dec 7 collections (${JSON.stringify(diagJson.collections)})`);

      // Verify Dashboard offline KPI & Troubleshooting numbers against Dec 7 snapshot without logic changes
      const tDashStart = performance.now();
      const dashRes = await client.fetch("/api/dashboard?date=2026-12-08");
      const dashMs = performance.now() - tDashStart;
      assert.equal(dashRes.status, 200);
      const dashJson = await dashRes.json();
      assert.equal(dashJson.ok, true);
      const dd = dashJson.data;
      assert.equal(dd.totalSales, 26432122, "Dashboard totalSales must match Dec 7 backup");
      assert.equal(dd.salesCount, 2789, "Dashboard salesCount must match Dec 7 backup");
      assert.equal(dd.totalPurchases, 22772115, "Dashboard totalPurchases must match Dec 7 backup");
      assert.equal(dd.purchaseCount, 100, "Dashboard purchaseCount must match Dec 7 backup");
      assert.equal(dd.totalExpenses, 2634436, "Dashboard totalExpenses must match Dec 7 reconciliation");
      assert.equal(dd.totalStockValue, 8696556, "Dashboard totalStockValue must match Dec 7 backup");
      assert.equal(dd.totalItemCount, 318, "Dashboard totalItemCount must match Dec 7 backup");
      assert.equal(dd.totalCustomersCount, 118, "Dashboard totalCustomersCount must match Dec 7 backup");
      assert.equal(dd.totalVendorsCount, 14, "Dashboard totalVendorsCount must match Dec 7 backup");
      console.log(`PASS: Dashboard Dec 7 KPIs verified in ${dashMs.toFixed(0)} ms (CashBank=${dd.cashBank?.current}, Receivables=${dd.receivables?.current}, Payables=${dd.payables?.current}, WorkingCapital=${dd.workingCapital}, Sales=${dd.totalSales}, Stock=${dd.totalStockValue})`);

      // Verify paginated invoices & summary paidCount
      const invPageRes = await client.fetch("/api/invoices?type=sale&paginated=1&limit=50");
      assert.equal(invPageRes.status, 200);
      const invPageJson = await invPageRes.json();
      assert.equal(invPageJson.ok, true);
      assert.ok(invPageJson.data.summary.totalCount > 0, "Backup invoices seeded cleanly offline");
      assert.ok(invPageJson.data.summary.paidCount > 0, "FULLY PAID count must be > 0 for existing cash/paid invoices");
      console.log(`PASS: Sale Invoices paginated offline (total=${invPageJson.data.summary.totalCount}, paidCount=${invPageJson.data.summary.paidCount})`);

      // Verify Customer search progressive Dada -> Dadan Khan (Name-only, NO code or phone matches)
      const [searchRes, codeSearchRes, phoneSearchRes] = await Promise.all([
        client.fetch("/api/parties/search?q=Dada"),
        client.fetch("/api/parties/search?q=12003015"),
        client.fetch("/api/parties/search?q=03456194133"),
      ]);
      assert.equal(searchRes.status, 200);
      assert.equal(codeSearchRes.status, 200);
      assert.equal(phoneSearchRes.status, 200);
      const searchJson = await searchRes.json();
      const codeSearchJson = await codeSearchRes.json();
      const phoneSearchJson = await phoneSearchRes.json();
      assert.equal(searchJson.ok, true);
      assert.equal(codeSearchJson.data.length, 0, "Customer search must match Customer Name ONLY (code query must return empty)");
      assert.equal(phoneSearchJson.data.length, 0, "Customer search must match Customer Name ONLY (phone query must return empty)");
      if (searchJson.data?.length > 0) {
        console.log(`PASS: Customer search 'Dada' returned #1 '${searchJson.data[0].name || searchJson.data[0].companyName}' (Name-only confirmed)`);
      }

      // Verify CRV-00333 (Dadan Khan) exists once in cash-receipts and 0 times in bank-receipts
      const [crCheckRes, brCheckRes] = await Promise.all([
        client.fetch("/api/cash-receipts?search=CRV-00333"),
        client.fetch("/api/bank-receipts"),
      ]);
      assert.equal(crCheckRes.status, 200);
      assert.equal(brCheckRes.status, 200);
      const crCheckJson = await crCheckRes.json();
      const brCheckJson = await brCheckRes.json();
      assert.equal(
        crCheckJson.data.filter((r) => r.receiptNumber === "CRV-00333").length,
        1,
        "CRV-00333 must exist exactly once in cash-receipts"
      );
      assert.equal(
        brCheckJson.data.filter((r) => r.receiptNumber === "CRV-00333" || r.voucherNo === "CRV-00333").length,
        0,
        "CRV-00333 must not leak into bank-receipts"
      );
      console.log("PASS: CRV-00333 verified unique in cash-receipts and absent from bank-receipts");

      // === 4B. Full Offline Master Data CRUD (Customer, Vendor, Item, Bank) ===
      const suffix = Date.now().toString().slice(-6);
      const custRes = await client.fetch("/api/parties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `E2E Customer ${suffix}`,
          companyName: `E2E Customer ${suffix}`,
          type: "Customer",
          phone: "03001112233",
          city: "Winder",
          openingBalance: 1500,
          balance: 1500,
        }),
      });
      assert.equal(custRes.status, 201, "Customer creation should succeed offline");
      const newCust = (await custRes.json()).data;

      const custPutRes = await client.fetch(`/api/parties/${newCust._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city: "Lasbela" }),
      });
      assert.equal(custPutRes.status, 200, "Customer update should succeed offline");

      const vendRes = await client.fetch("/api/parties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `E2E Supplier ${suffix}`,
          companyName: `E2E Supplier ${suffix}`,
          type: "Vendor",
          phone: "03004445566",
          city: "Karachi",
          openingBalance: 0,
        }),
      });
      assert.equal(vendRes.status, 201, "Supplier creation should succeed offline");
      const newVendor = (await vendRes.json()).data;

      const vendPutRes = await client.fetch(`/api/parties/${newVendor._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city: "Hub" }),
      });
      assert.equal(vendPutRes.status, 200, "Supplier update should succeed offline");

      const itemRes = await client.fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `E2E Lubricant ${suffix}`,
          code: `OIL-${suffix}`,
          category: "Lubricants",
          unit: "Ctn",
          purchasePrice: 4000,
          salePrice: 5000,
          openingStock: 20,
          stock: 20,
        }),
      });
      assert.equal(itemRes.status, 201, "Item creation should succeed offline");
      const newItem = (await itemRes.json()).data;

      const itemPutRes = await client.fetch(`/api/items/${newItem._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ salePrice: 5200 }),
      });
      assert.equal(itemPutRes.status, 200, "Item update should succeed offline");

      const bankRes = await client.fetch("/api/banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `E2E Bank ${suffix}`,
          bankName: `E2E Bank ${suffix}`,
          accountNo: `PK00E2E${suffix}`,
          openingBalance: 10000,
        }),
      });
      assert.equal(bankRes.status, 201, "Bank account creation should succeed offline");
      const newBank = (await bankRes.json()).data;
      console.log(`PASS: Master data CRUD verified offline (Customer ${newCust._id}, Supplier ${newVendor._id}, Item ${newItem._id}, Bank ${newBank._id})`);

      // === 4C. Full Offline Financial Transactions & Duplicate Guard ===
      const testInvNo = `SI-E2E-${suffix}`;
      const testReturnNo = `SR-E2E-${suffix}`;
      const testPurchNo = `PI-E2E-${suffix}`;
      const testCrvNo = `CRV-E2E-${suffix}`;
      const testCpvNo = `CPV-E2E-${suffix}`;
      const testIncomeTitle = `E2E Other Income ${suffix}`;
      const testJvNo = `JV-E2E-${suffix}`;

      const postPayload = {
        invoiceNo: testInvNo,
        type: "sale",
        date: "2026-12-06",
        partyId: newCust._id,
        partyName: newCust.name,
        customerName: newCust.name,
        paymentMethod: "Credit",
        paymentAccountId: "credit",
        paymentTerms: "Credit on Bill",
        isCreditBill: true,
        status: "posted",
        totalAmount: 5000,
        amountReceived: 0,
        lines: [
          {
            itemId: newItem._id,
            description: newItem.name,
            cartons: 1,
            rate: 5000,
            grossAmount: 5000,
            discountPercent: 0,
            netAmount: 5000,
          },
        ],
      };

      const createRes1 = await client.fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(postPayload),
      });
      assert.equal(createRes1.status, 201, "First offline invoice save should return 201 Created");

      const createRes2 = await client.fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(postPayload),
      });
      assert.equal(createRes2.status, 200, "Duplicate POST for same invoiceNo must coalesce cleanly to 200");

      const verifyCreated = await client.fetch(`/api/invoices?type=sale&search=${encodeURIComponent(testInvNo)}`);
      const verifyJson = await verifyCreated.json();
      assert.equal(verifyJson.data.length, 1, "Duplicate guard prevented double invoice creation offline");
      assert.equal(verifyJson.data[0].paymentMethod, "Credit");
      assert.equal(verifyJson.data[0].amountReceived, 0);

      const retRes = await client.fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceNo: testReturnNo,
          type: "sale_return",
          date: "2026-12-06",
          partyId: newCust._id,
          partyName: newCust.name,
          customerName: newCust.name,
          paymentMethod: "Credit",
          status: "posted",
          totalAmount: 1000,
          lines: [{ itemId: newItem._id, description: newItem.name, cartons: 1, rate: 1000, grossAmount: 1000, netAmount: 1000 }],
        }),
      });
      assert.equal(retRes.status, 201, "Sale Return creation should succeed offline");

      const purchRes = await client.fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceNo: testPurchNo,
          type: "purchase",
          date: "2026-12-06",
          partyId: newVendor._id,
          partyName: newVendor.name,
          vendorName: newVendor.name,
          paymentMethod: "Credit",
          status: "posted",
          totalAmount: 4000,
          lines: [{ itemId: newItem._id, description: newItem.name, cartons: 1, rate: 4000, grossAmount: 4000, netAmount: 4000 }],
        }),
      });
      assert.equal(purchRes.status, 201, "Purchase Invoice creation should succeed offline");

      const crPayload = {
        receiptNumber: testCrvNo,
        date: "2026-12-06",
        partyId: newCust._id,
        party: newCust._id,
        amount: 1000,
        remarks: "E2E offline receipt test",
        status: "Posted",
      };
      const crRes = await client.fetch("/api/cash-receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(crPayload),
      });
      assert.equal(crRes.status, 201, "First offline cash receipt creation should return 201");

      const crDupRes = await client.fetch("/api/cash-receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(crPayload),
      });
      assert.equal(crDupRes.status, 200, "Duplicate POST for same receiptNumber must coalesce cleanly to 200");

      const crv333DupRes = await client.fetch("/api/cash-receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ receiptNumber: "CRV-00333", date: "2026-10-10", partyId: newCust._id, amount: 50000, status: "Posted" }),
      });
      assert.equal(crv333DupRes.status, 200, "Retried CRV-00333 save must coalesce to existing record without duplicating");

      const cpRes = await client.fetch("/api/cash-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voucherNo: testCpvNo,
          paymentType: "party",
          date: "2026-12-06",
          partyId: newVendor._id,
          amount: 500,
          narration: "E2E offline cash payment",
          status: "Posted",
        }),
      });
      assert.ok(cpRes.ok, "Offline cash payment creation should succeed");

      const incRes = await client.fetch("/api/other-incomes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: testIncomeTitle,
          incomeType: "Misc",
          paymentMethod: "Cash",
          date: "2026-12-06",
          amount: 750,
          description: "E2E offline other income",
        }),
      });
      assert.equal(incRes.status, 201, "Offline other income creation should succeed");

      const jvRes = await client.fetch("/api/journal-entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: [
            { date: "2026-12-06", voucherNo: testJvNo, accountCode: "1111", accountTitle: "Cash", debit: 250, credit: 0, remarks: "E2E JV" },
            { date: "2026-12-06", voucherNo: testJvNo, accountCode: "40002001", accountTitle: "Other Income", debit: 0, credit: 250, remarks: "E2E JV" },
          ],
        }),
      });
      assert.ok(jvRes.ok, "Offline journal entry creation should succeed");
      console.log(`PASS: All offline transactions persisted (${testInvNo}, ${testReturnNo}, ${testPurchNo}, ${testCrvNo}, ${testCpvNo}, ${testJvNo})`);

      // === 4D. All Accounting & Analytical Report Endpoints Offline ===
      const reportEndpoints = [
        "/api/reports/balance-sheet",
        "/api/reports/trial-balance",
        "/api/reports/profit-loss",
        "/api/reports/cash-flow",
        "/api/reports/daily-cash-book",
        `/api/reports/party-ledger?partyId=${encodeURIComponent(newCust._id)}`,
        `/api/reports/stock-ledger?itemId=${encodeURIComponent(newItem._id)}`,
        `/api/reports/bank-ledger?bankId=${encodeURIComponent(newBank._id)}`,
        `/api/reports/inventory-ledger?itemId=${encodeURIComponent(newItem._id)}`,
        "/api/reports/financial-health",
        "/api/reports/tax-reports",
      ];
      const reportResponses = await Promise.all(reportEndpoints.map((u) => client.fetch(u)));
      for (let i = 0; i < reportEndpoints.length; i++) {
        assert.equal(reportResponses[i].status, 200, `Report endpoint failed: ${reportEndpoints[i]} returned ${reportResponses[i].status}`);
      }
      console.log(`PASS: All ${reportEndpoints.length} accounting & inventory report endpoints returned HTTP 200 offline`);

      // === 4E. Key ERP SSR Pages Return HTTP 200 Offline ===
      const ssrPages = [
        "/dashboard",
        "/sales/sale-invoice",
        "/sales/pos-counter-sale",
        "/sales/sale-return",
        "/purchases/purchase-invoice",
        "/maintain/customer-balances",
        "/maintain/vendors",
        "/maintain/items",
        "/maintain/banks",
        "/receipts/cash-receipt",
        "/payments/cash-payment",
        "/reports/sales/customer-balances",
        "/reports/purchase/vendor-balances",
        "/reports/financial/balance-sheet",
        "/reports/financial/trial-balance",
        "/reports/financial/profit-loss",
        "/settings/sync-status",
      ];
      for (const route of ssrPages) {
        const res = await client.fetch(route);
        assert.equal(res.status, 200, `SSR page failed: ${route} returned ${res.status}`);
      }
      console.log(`PASS: All ${ssrPages.length} ERP SSR UI pages rendered HTTP 200 offline`);

      // === 4F. Role-Based Authorization (sales_user vs Super Admin) Offline ===
      const salesUsername = `e2e_sales_${suffix}`;
      const createSalesUserRes = await client.fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "E2E Sales User",
          username: salesUsername,
          password: "SalesUser123!",
          role: "sales_user",
        }),
      });
      assert.ok(createSalesUserRes.ok, "Creating offline sales_user should succeed");

      await loginOffline(client, salesUsername, "SalesUser123!");
      const salesPartiesRes = await client.fetch("/api/parties");
      assert.equal(salesPartiesRes.status, 200);
      const salesParties = (await salesPartiesRes.json()).data || [];
      assert.ok(salesParties.every((p) => p.type === "Customer"), "sales_user must only see Customer parties");

      const forbiddenVendorPost = await client.fetch("/api/parties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Blocked Vendor", type: "Vendor" }),
      });
      assert.equal(forbiddenVendorPost.status, 403, "sales_user must get 403 when creating Vendor");

      const forbiddenPurchPost = await client.fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceNo: `PI-BLK-${suffix}`, type: "purchase", totalAmount: 100, lines: [] }),
      });
      assert.equal(forbiddenPurchPost.status, 403, "sales_user must get 403 when creating Purchase invoice");
      console.log("PASS: Role-based offline authorization verified (sales_user scoped & restricted to 403)");

      // Store expected test records on disk check
      const invDiskFile = path.join(tempUserDataDir, "local-db", "invoices.json");
      assert.ok(fs.existsSync(invDiskFile), "Persistent AppData invoices.json must exist on disk");
      const invDiskText = fs.readFileSync(invDiskFile, "utf8");
      assert.ok(invDiskText.includes(testInvNo) && invDiskText.includes(testReturnNo) && invDiskText.includes(testPurchNo), "invoices.json must contain all newly saved offline invoices");

      await stopElectronProcess(launch1.proc, launch1.status.pid, installedExeDir);

      console.log("\n=== 5. Verify Close & Reopen Persistence Recovery Without Internet ===");
      const launch2 = await launchElectronAndWaitReady(installedExe, tempUserDataDir);
      const baseUrl2 = `http://127.0.0.1:${launch2.status.port}`;
      try {
        const client2 = new CookieClient(baseUrl2);
        await loginOffline(client2, "superadmin", "superadmin");

        const [pCustRes, pItemRes, pBankRes, pSaleRes, pRetRes, pPurchRes, pCrRes, pCpRes, pIncRes, pJvRes] = await Promise.all([
          client2.fetch(`/api/parties/${newCust._id}`),
          client2.fetch(`/api/items/${newItem._id}`),
          client2.fetch("/api/banks"),
          client2.fetch(`/api/invoices?type=sale&search=${encodeURIComponent(testInvNo)}`),
          client2.fetch(`/api/invoices?type=sale_return&search=${encodeURIComponent(testReturnNo)}`),
          client2.fetch(`/api/invoices?type=purchase&search=${encodeURIComponent(testPurchNo)}`),
          client2.fetch("/api/cash-receipts"),
          client2.fetch("/api/cash-payments"),
          client2.fetch(`/api/other-incomes?search=${encodeURIComponent(testIncomeTitle)}`),
          client2.fetch("/api/journal-entries"),
        ]);

        assert.equal((await pCustRes.json()).data.city, "Lasbela", "Updated Customer must persist across restart");
        assert.equal((await pItemRes.json()).data.salePrice, 5200, "Updated Item must persist across restart");
        assert.ok((await pBankRes.json()).data.some((b) => b._id === newBank._id), "New Bank must persist across restart");
        assert.equal((await pSaleRes.json()).data.length, 1, "Sale Invoice must survive restart");
        assert.equal((await pRetRes.json()).data.length, 1, "Sale Return must survive restart");
        assert.equal((await pPurchRes.json()).data.length, 1, "Purchase Invoice must survive restart");
        assert.ok((await pCrRes.json()).data.some((r) => r.receiptNumber === testCrvNo), "Cash Receipt must survive restart");
        assert.ok((await pCpRes.json()).data.some((r) => r.voucherNo === testCpvNo), "Cash Payment must survive restart");
        assert.ok((await pIncRes.json()).data.some((r) => r.title === testIncomeTitle), "Other Income must survive restart");
        assert.ok((await pJvRes.json()).data.some((r) => r.voucherNo === testJvNo), "Journal Entry must survive restart");

        console.log(`PASS: Restart recovery verified! All 10 offline entity types survived full EXE shutdown & relaunch`);
      } finally {
        await stopElectronProcess(launch2.proc, launch2.status.pid, installedExeDir);
      }
    } catch (innerErr) {
      const logFile = path.join(tempUserDataDir, "logs", "desktop-server.log");
      if (fs.existsSync(logFile)) {
        console.error("\n--- Desktop Server Log Tail ---\n" + fs.readFileSync(logFile, "utf8").slice(-2000));
      }
      throw innerErr;
    } finally {
      await stopElectronProcess(launch1.proc, launch1.status.pid, installedExeDir);
    }
  } finally {
    // Clean up test installation cleanly via silent uninstaller
    if (didTestSilentInstall && fs.existsSync(tempInstallDir)) {
      const uninstName = fs.readdirSync(tempInstallDir).find((f) => /^Uninstall.*\.exe$/i.test(f));
      if (uninstName) {
        spawnSync(path.join(tempInstallDir, uninstName), ["/S"], { windowsHide: true, timeout: 60000 });
        await sleep(2500);
      }
    }
    try { fs.rmSync(tempInstallDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(tempUserDataDir, { recursive: true, force: true }); } catch {}
  }

  console.log("\nALL DESKTOP EXE E2E TESTS PASSED!");
}

main().catch((err) => {
  console.error("\nDESKTOP E2E TEST FAILED:", err);
  process.exit(1);
});
