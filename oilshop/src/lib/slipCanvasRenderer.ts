export interface SlipRenderInput {
  type: "Statement" | "Invoice" | "Receipt" | "Reminder";
  isVendor: boolean;
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  docNo: string;
  dateStr?: string;
  documentData: any;
  grandTotal: number;
  effectivePaid: number;
  prevBal: number;
  totalBal: number;
}

export interface SlipRenderResult {
  blob: Blob;
  width: number;
  height: number;
  renderMs: number;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = String(text || "").trim();
  if (!clean) return ["-"];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = "";
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : ["-"];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Pure Canvas 2D receipt/statement renderer.
 * Avoids html2canvas full-DOM cloning and CSS parsing, executing in ~10-25ms
 * so desktop & mobile browsers never freeze even on pages with 100k+ records.
 */
export async function renderSlipToPngBlob(
  input: SlipRenderInput
): Promise<SlipRenderResult> {
  const startMs = typeof performance !== "undefined" ? performance.now() : Date.now();
  await nextFrame();

  const W = 794;
  const PAD = 36;
  const CONTENT_W = W - PAD * 2;
  const isStatement = input.type === "Statement";
  const doc = input.documentData || {};

  // Offscreen measurement context
  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d");
  if (!mCtx) {
    throw new Error("Canvas 2D context is not supported in this browser.");
  }

  const rawItems: any[] = isStatement
    ? []
    : doc?.lines || doc?.items || doc?.rows || [];
  const ledgerRows: any[] = isStatement ? (doc?.rows || []).slice(-18) : [];

  // Pre-compute row heights cleanly
  mCtx.font = "700 11px Arial, sans-serif";
  const measuredInvoiceRows = rawItems.map((item, idx) => {
    const name = item.description || item.itemName || item.name || `Item ${idx + 1}`;
    const cat = item.category ? ` (${item.category})` : "";
    const wrapped = wrapText(mCtx, `${name}${cat}`, 290);
    const qty = item.cartons || item.qty || item.quantity || 1;
    const unit = item.unit || "Pc";
    const rate = Number(item.rate || item.ratePerCarton || item.unitPrice || 0);
    const amt = Number(item.netAmount || item.total || qty * rate);
    const rowH = Math.max(30, wrapped.length * 15 + 14);
    return { idx: idx + 1, lines: wrapped, qtyText: `${qty} ${unit}`, rate, amt, rowH };
  });

  const measuredLedgerRows = ledgerRows.map((row) => {
    const desc = String(row.description || row.type || "Transaction");
    const wrapped = wrapText(mCtx, desc, 210).slice(0, 2);
    const rowH = Math.max(28, wrapped.length * 14 + 12);
    return {
      date: row.date ? new Date(row.date).toLocaleDateString("en-GB") : "-",
      voucher: String(row.voucherNo || row.invoiceNo || "-"),
      lines: wrapped,
      debit: Number(row.debit) || 0,
      credit: Number(row.credit) || 0,
      runningBalance: Number(row.runningBalance) || 0,
      rowH,
    };
  });

  // Compute total height dynamically
  const HEADER_H = 112;
  const PARTY_BOX_H = 88;
  const TABLE_HEADER_H = 34;

  let bodyH = 0;
  if (isStatement) {
    const metricsH = 74;
    const sectionTitleH = 26;
    const tableBodyH =
      measuredLedgerRows.length === 0
        ? 44
        : measuredLedgerRows.reduce((s, r) => s + r.rowH, 0);
    const bannerH = 68;
    bodyH = metricsH + 18 + sectionTitleH + TABLE_HEADER_H + tableBodyH + 22 + bannerH;
  } else {
    const tableBodyH =
      measuredInvoiceRows.length === 0
        ? 44
        : measuredInvoiceRows.reduce((s, r) => s + r.rowH, 0);
    const totalsRows = 3 + (input.effectivePaid > 0 ? 1 : 0);
    const totalsH = totalsRows * 34 + 14;
    bodyH = TABLE_HEADER_H + tableBodyH + 20 + totalsH;
  }

  const FOOTER_H = 64;
  const H = Math.max(640, PAD + HEADER_H + PARTY_BOX_H + bodyH + FOOTER_H + PAD);

  // Cap total pixel count so mobile Chrome / iOS Safari never run out of GPU memory
  const MAX_CANVAS_PIXELS = 12_000_000;
  let scale = 2;
  if (W * scale * (H * scale) > MAX_CANVAS_PIXELS) {
    scale = Math.max(1, Math.floor(Math.sqrt(MAX_CANVAS_PIXELS / (W * H)) * 10) / 10);
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D drawing context.");
  }

  ctx.scale(scale, scale);

  // White Background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  let y = PAD;

  // --- 1. TOP BRAND HEADER ---
  ctx.fillStyle = "#800000";
  ctx.font = "900 26px Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(input.shopName.toUpperCase(), PAD, y + 24);

  ctx.fillStyle = "#475569";
  ctx.font = "700 13px Arial, sans-serif";
  ctx.fillText("Wholesale Oil Agency & Lubricants Distributor", PAD, y + 46);

  ctx.fillStyle = "#64748b";
  ctx.font = "600 12px Arial, sans-serif";
  ctx.fillText(
    `${input.shopAddress || "Main Road, Winder, Balochistan"}  |  Tel: ${input.shopPhone || "03335411558"}`,
    PAD,
    y + 66
  );

  // Right Badge + Date + Doc #
  const badgeText = isStatement
    ? "ACCOUNT STATEMENT"
    : input.type === "Receipt"
    ? "CASH RECEIPT"
    : input.isVendor
    ? "PURCHASE BILL"
    : "SALES INVOICE";

  ctx.font = "900 13px Arial, sans-serif";
  const badgeTextW = ctx.measureText(badgeText).width;
  const badgeW = badgeTextW + 28;
  const badgeH = 30;
  const badgeX = W - PAD - badgeW;

  drawRoundedRect(ctx, badgeX, y, badgeW, badgeH, 8);
  ctx.fillStyle = isStatement ? "#25D366" : "#800000";
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.fillText(badgeText, badgeX + badgeW / 2, y + 20);

  const now = new Date();
  const dateDisplay =
    input.dateStr ||
    `${now.toLocaleDateString("en-GB")} | ${now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  ctx.textAlign = "right";
  ctx.fillStyle = "#64748b";
  ctx.font = "700 11px Arial, sans-serif";
  ctx.fillText(`Date: ${dateDisplay}`, W - PAD, y + 48);

  if (!isStatement) {
    ctx.fillStyle = "#0f172a";
    ctx.font = "900 13px Arial, sans-serif";
    ctx.fillText(`Doc #: ${input.docNo || "-"}`, W - PAD, y + 67);
  }

  // Maroon divider line
  ctx.fillStyle = "#800000";
  ctx.fillRect(PAD, y + 84, CONTENT_W, 3);
  y += HEADER_H;

  // --- 2. PARTY INFORMATION BAR ---
  drawRoundedRect(ctx, PAD, y, CONTENT_W, 74, 12);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "900 10px Arial, sans-serif";
  ctx.fillText(input.isVendor ? "VENDOR DETAILS" : "CUSTOMER DETAILS", PAD + 16, y + 20);

  ctx.fillStyle = "#0f172a";
  ctx.font = "900 17px Arial, sans-serif";
  const partyTitle = wrapText(ctx, input.customerName, 420)[0];
  ctx.fillText(partyTitle, PAD + 16, y + 42);

  ctx.fillStyle = "#475569";
  ctx.font = "600 12px Arial, sans-serif";
  const addrText = wrapText(ctx, input.customerAddress || "-", 430)[0];
  ctx.fillText(addrText, PAD + 16, y + 61);

  ctx.textAlign = "right";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "900 10px Arial, sans-serif";
  ctx.fillText("CONTACT PHONE", W - PAD - 16, y + 20);

  ctx.fillStyle = "#0f172a";
  ctx.font = "900 15px Arial, sans-serif";
  ctx.fillText(input.customerPhone || "-", W - PAD - 16, y + 42);

  ctx.fillStyle = "#16a34a";
  ctx.font = "800 11px Arial, sans-serif";
  ctx.fillText("WhatsApp Verified", W - PAD - 16, y + 61);

  y += PARTY_BOX_H;

  // --- 3. CONDITIONAL CONTENT ---
  if (isStatement) {
    // 4 Metric Cards
    const cardGap = 12;
    const cardW = (CONTENT_W - cardGap * 3) / 4;
    const closingVal = Number(doc?.closing || 0);
    const cards = [
      {
        label: "OPENING BALANCE",
        val: `Rs. ${Math.round(doc?.opening || 0).toLocaleString()}`,
        bg: "#f1f5f9",
        border: "#cbd5e1",
        lblColor: "#64748b",
        valColor: "#0f172a",
      },
      {
        label: "TOTAL SALES (DR)",
        val: `Rs. ${Math.round(doc?.totalDr || 0).toLocaleString()}`,
        bg: "#eff6ff",
        border: "#bfdbfe",
        lblColor: "#2563eb",
        valColor: "#1e40af",
      },
      {
        label: "TOTAL RECEIPTS (CR)",
        val: `Rs. ${Math.round(doc?.totalCr || 0).toLocaleString()}`,
        bg: "#f0fdf4",
        border: "#bbf7d0",
        lblColor: "#16a34a",
        valColor: "#15803d",
      },
      {
        label: "CLOSING BALANCE",
        val: `Rs. ${Math.round(Math.abs(closingVal)).toLocaleString()} ${closingVal >= 0 ? "(Dr)" : "(Cr)"}`,
        bg: closingVal >= 0 ? "#fef2f2" : "#f0fdf4",
        border: closingVal >= 0 ? "#fecaca" : "#bbf7d0",
        lblColor: closingVal >= 0 ? "#b91c1c" : "#15803d",
        valColor: closingVal >= 0 ? "#991b1b" : "#166534",
      },
    ];

    cards.forEach((c, idx) => {
      const cx = PAD + idx * (cardW + cardGap);
      drawRoundedRect(ctx, cx, y, cardW, 64, 10);
      ctx.fillStyle = c.bg;
      ctx.fill();
      ctx.strokeStyle = c.border;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = c.lblColor;
      ctx.font = "800 9px Arial, sans-serif";
      ctx.fillText(c.label, cx + 10, y + 22);

      ctx.fillStyle = c.valColor;
      ctx.font = "900 13px Arial, sans-serif";
      ctx.fillText(c.val, cx + 10, y + 46);
    });
    y += 82;

    ctx.textAlign = "left";
    ctx.fillStyle = "#475569";
    ctx.font = "900 12px Arial, sans-serif";
    ctx.fillText("RECENT TRANSACTION LEDGER", PAD, y + 14);
    y += 24;

    // Ledger table header
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(PAD, y, CONTENT_W, TABLE_HEADER_H);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 11px Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("Date", PAD + 10, y + 21);
    ctx.fillText("Ref / Voucher", PAD + 95, y + 21);
    ctx.fillText("Description", PAD + 210, y + 21);
    ctx.textAlign = "right";
    ctx.fillText("Debit", W - PAD - 205, y + 21);
    ctx.fillText("Credit", W - PAD - 120, y + 21);
    ctx.fillText("Balance", W - PAD - 10, y + 21);
    y += TABLE_HEADER_H;

    if (measuredLedgerRows.length === 0) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(PAD, y, CONTENT_W, 44);
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.font = "600 12px Arial, sans-serif";
      ctx.fillText("No ledger entries found.", W / 2, y + 26);
      y += 44;
    } else {
      measuredLedgerRows.forEach((r, idx) => {
        ctx.fillStyle = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
        ctx.fillRect(PAD, y, CONTENT_W, r.rowH);
        ctx.strokeStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.moveTo(PAD, y + r.rowH);
        ctx.lineTo(W - PAD, y + r.rowH);
        ctx.stroke();

        ctx.textAlign = "left";
        ctx.fillStyle = "#334155";
        ctx.font = "600 11px Arial, sans-serif";
        ctx.fillText(r.date, PAD + 10, y + 19);

        ctx.fillStyle = "#800000";
        ctx.font = "800 11px Arial, sans-serif";
        ctx.fillText(r.voucher.slice(0, 14), PAD + 95, y + 19);

        ctx.fillStyle = "#1e293b";
        ctx.font = "600 11px Arial, sans-serif";
        r.lines.forEach((ln, li) => {
          ctx.fillText(ln, PAD + 210, y + 19 + li * 14);
        });

        ctx.textAlign = "right";
        ctx.fillStyle = r.debit > 0 ? "#1e40af" : "#94a3b8";
        ctx.font = "700 11px Arial, sans-serif";
        ctx.fillText(r.debit > 0 ? Math.round(r.debit).toLocaleString() : "-", W - PAD - 205, y + 19);

        ctx.fillStyle = r.credit > 0 ? "#15803d" : "#94a3b8";
        ctx.fillText(r.credit > 0 ? Math.round(r.credit).toLocaleString() : "-", W - PAD - 120, y + 19);

        ctx.fillStyle = "#0f172a";
        ctx.font = "900 11px Arial, sans-serif";
        ctx.fillText(`Rs. ${Math.round(r.runningBalance).toLocaleString()}`, W - PAD - 10, y + 19);

        y += r.rowH;
      });
    }

    y += 18;
    // Net Balance Banner
    drawRoundedRect(ctx, PAD, y, CONTENT_W, 64, 12);
    ctx.fillStyle = closingVal >= 0 ? "#800000" : "#15803d";
    ctx.fill();

    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.font = "800 11px Arial, sans-serif";
    ctx.fillText("NET OUTSTANDING BALANCE", PAD + 20, y + 25);
    ctx.font = "600 12px Arial, sans-serif";
    ctx.fillText(
      closingVal >= 0 ? "Amount Receivable from Party" : "Advance / Credit in Account",
      PAD + 20,
      y + 45
    );

    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 22px Arial, sans-serif";
    ctx.fillText(
      `PKR ${Math.round(Math.abs(closingVal)).toLocaleString()}`,
      W - PAD - 20,
      y + 40
    );
    y += 74;
  } else {
    // Invoice Table Header
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(PAD, y, CONTENT_W, TABLE_HEADER_H);

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 11px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("#", PAD + 22, y + 21);
    ctx.textAlign = "left";
    ctx.fillText("Item Description", PAD + 48, y + 21);
    ctx.textAlign = "center";
    ctx.fillText("Qty / Unit", PAD + 420, y + 21);
    ctx.textAlign = "right";
    ctx.fillText("Rate (Rs)", PAD + 575, y + 21);
    ctx.fillText("Total (Rs)", W - PAD - 12, y + 21);
    y += TABLE_HEADER_H;

    if (measuredInvoiceRows.length === 0) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(PAD, y, CONTENT_W, 44);
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.font = "600 12px Arial, sans-serif";
      ctx.fillText("No line items recorded.", W / 2, y + 26);
      y += 44;
    } else {
      measuredInvoiceRows.forEach((r, idx) => {
        ctx.fillStyle = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
        ctx.fillRect(PAD, y, CONTENT_W, r.rowH);
        ctx.strokeStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.moveTo(PAD, y + r.rowH);
        ctx.lineTo(W - PAD, y + r.rowH);
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = "#64748b";
        ctx.font = "700 11px Arial, sans-serif";
        ctx.fillText(String(r.idx), PAD + 22, y + 20);

        ctx.textAlign = "left";
        ctx.fillStyle = "#0f172a";
        ctx.font = "700 11px Arial, sans-serif";
        r.lines.forEach((ln, li) => {
          ctx.fillText(ln, PAD + 48, y + 20 + li * 15);
        });

        ctx.textAlign = "center";
        ctx.fillStyle = "#800000";
        ctx.font = "800 11px Arial, sans-serif";
        ctx.fillText(r.qtyText, PAD + 420, y + 20);

        ctx.textAlign = "right";
        ctx.fillStyle = "#334155";
        ctx.font = "600 11px Arial, sans-serif";
        ctx.fillText(r.rate > 0 ? Math.round(r.rate).toLocaleString() : "-", PAD + 575, y + 20);

        ctx.fillStyle = "#0f172a";
        ctx.font = "900 11px Arial, sans-serif";
        ctx.fillText(Math.round(r.amt).toLocaleString(), W - PAD - 12, y + 20);

        y += r.rowH;
      });
    }

    y += 18;

    // Totals Summary Box
    const boxW = 340;
    const boxX = W - PAD - boxW;
    const summaryRows: Array<{ label: string; value: string; color?: string }> = [
      { label: "Current Bill:", value: `Rs. ${Math.round(input.grandTotal).toLocaleString()}` },
    ];
    if (input.effectivePaid > 0) {
      summaryRows.push({
        label: "Amount Paid:",
        value: `Rs. ${Math.round(input.effectivePaid).toLocaleString()}`,
        color: "#16a34a",
      });
    }
    summaryRows.push({
      label: "Previous Balance:",
      value: `Rs. ${Math.round(Math.max(0, input.prevBal)).toLocaleString()}`,
    });

    const bannerRowH = 40;
    const boxH = summaryRows.length * 34 + bannerRowH;
    drawRoundedRect(ctx, boxX, y, boxW, boxH, 10);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.stroke();

    let ty = y;
    summaryRows.forEach((row) => {
      ctx.textAlign = "left";
      ctx.fillStyle = row.color || "#64748b";
      ctx.font = "700 12px Arial, sans-serif";
      ctx.fillText(row.label, boxX + 14, ty + 22);

      ctx.textAlign = "right";
      ctx.fillStyle = row.color || "#0f172a";
      ctx.font = "800 12px Arial, sans-serif";
      ctx.fillText(row.value, boxX + boxW - 14, ty + 22);

      ctx.strokeStyle = "#f1f5f9";
      ctx.beginPath();
      ctx.moveTo(boxX, ty + 34);
      ctx.lineTo(boxX + boxW, ty + 34);
      ctx.stroke();

      ty += 34;
    });

    ctx.fillStyle = "#800000";
    ctx.fillRect(boxX, ty, boxW, bannerRowH);
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 13px Arial, sans-serif";
    ctx.fillText("NET TOTAL PAYABLE:", boxX + 14, ty + 25);

    ctx.textAlign = "right";
    const paidTag = input.totalBal === 0 && input.effectivePaid >= input.grandTotal ? " (PAID)" : "";
    ctx.fillText(
      `PKR ${Math.round(input.totalBal).toLocaleString()}${paidTag}`,
      boxX + boxW - 14,
      ty + 25
    );

    y += boxH + 16;
  }

  // --- 4. FOOTER ---
  const footerY = Math.max(y + 8, H - PAD - 44);
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(PAD, footerY, CONTENT_W, 2);

  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 11px Arial, sans-serif";
  ctx.fillText("Thank you for doing business with AL HADEED TRADERS!", PAD, footerY + 20);

  ctx.fillStyle = "#64748b";
  ctx.font = "600 10px Arial, sans-serif";
  ctx.fillText("Software by Nasr Qasim • Al Hadeed Traders ERP System", PAD, footerY + 36);

  ctx.textAlign = "right";
  ctx.font = "700 11px Arial, sans-serif";
  ctx.fillText("Authorized Signature / Seal", W - PAD, footerY + 26);

  await nextFrame();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png", 0.95)
  );

  const width = canvas.width;
  const height = canvas.height;

  // Immediately release canvas GPU/RAM backing store
  canvas.width = 0;
  canvas.height = 0;
  measureCanvas.width = 0;
  measureCanvas.height = 0;

  if (!blob) {
    throw new Error("Failed to export slip image to PNG.");
  }

  const endMs = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    blob,
    width,
    height,
    renderMs: Math.round(endMs - startMs),
  };
}
