import { ok } from "@/lib/api";
import { getDocuments, createDocument } from "@/lib/firestore/genericRepository";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);

    const [invoices, cashReceipts, cashPayments, bankReceipts, bankPayments, fundTransfers, deletedLogs, users] = await Promise.all([
      getDocuments("invoices").catch(() => []),
      getDocuments("cashreceipts").catch(() => []),
      getDocuments("cashpayments").catch(() => []),
      getDocuments("bankreceipts").catch(() => []),
      getDocuments("bankpayments").catch(() => []),
      getDocuments("fund_transfers").catch(() => []),
      getDocuments("deleted_transactions").catch(() => []),
      getDocuments("users").catch(() => [])
    ]);

    // Record heartbeat for current user session if logged in
    if (session?.user) {
      const uName = session.user.name || session.user.email || "Admin";
      // Update session timestamp in memory / collection
      createDocument("user_heartbeats", {
        userId: (session.user as any).id || uName,
        name: uName,
        email: session.user.email,
        role: (session.user as any).role || "admin",
        lastActive: new Date().toISOString(),
      }, `hb_${uName}`).catch(() => null);
    }

    const heartbeats = await getDocuments("user_heartbeats").catch(() => []);
    const now = Date.now();

    // 1. Map Active Users
    const activeUsers = users.map((u: any) => {
      const uKey = u.name || u.email || u.username;
      const hb = heartbeats.find((h: any) => h.name === uKey || h.email === u.email || h.userId === String(u._id || u.id));
      
      const lastActiveTime = hb ? new Date(hb.lastActive || hb.updatedAt || 0).getTime() : new Date(u.updatedAt || u.createdAt || 0).getTime();
      const diffMinutes = Math.floor((now - lastActiveTime) / (1000 * 60));
      const isOnline = diffMinutes <= 15; // Online if active in last 15 minutes

      return {
        id: u._id || u.id,
        name: u.name || u.username || "Team Member",
        role: u.role || "salesman",
        status: isOnline ? "online" : "offline",
        lastActive: isOnline ? "Active now" : (diffMinutes < 1440 ? `${diffMinutes}m ago` : `${Math.floor(diffMinutes / 1440)}d ago`),
        loginTime: hb?.lastActive ? new Date(hb.lastActive).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "Earlier",
        initials: (u.name || u.username || "U").substring(0, 2).toUpperCase()
      };
    });

    // Make sure current user shows online at top
    if (session?.user && !activeUsers.some((u: any) => u.status === "online")) {
      activeUsers.unshift({
        id: "current_user",
        name: session.user.name || "Administrator",
        role: (session.user as any).role || "admin",
        status: "online",
        lastActive: "Active now",
        loginTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        initials: (session.user.name || "AD").substring(0, 2).toUpperCase()
      });
    }

    // 2. Map Transactions (Real-time and Deleted entries)
    const txList: any[] = [];

    // Sales & Purchases
    for (const inv of invoices.slice(0, 40)) {
      if (inv.status === "cancelled" || inv.status === "Cancelled") continue;
      const isSale = ["sale", "pos", "tax_sale", "non_tax_sale"].includes(inv.type);
      const isReturn = ["sale_return", "non_tax_sale_return"].includes(inv.type);
      const isPurchase = ["purchase", "non_tax_purchase"].includes(inv.type);

      let typeName = isSale ? "Sale Invoice" : isReturn ? "Sale Return" : isPurchase ? "Purchase" : "Invoice";
      const total = Number(inv.totalAmount) || 0;

      txList.push({
        id: inv.invoiceNo || inv.serialNo || inv._id,
        voucherNo: inv.invoiceNo || inv.serialNo || "INV",
        type: typeName,
        party: inv.customerName || inv.partyName || (isSale ? "Walk-in Customer" : "Vendor"),
        time: inv.date || inv.createdAt || new Date().toISOString(),
        amount: total,
        amountFormatted: `${isPurchase || isReturn ? "-" : "+"}Rs. ${Math.round(total).toLocaleString()}`,
        status: "Posted",
        isDeleted: false
      });
    }

    // Cash Receipts
    for (const cr of cashReceipts.slice(0, 25)) {
      if (cr.status === "Cancelled") continue;
      const amt = Number(cr.amount) || 0;
      txList.push({
        id: cr.voucherNo || cr.receiptNumber || cr._id,
        voucherNo: cr.voucherNo || cr.receiptNumber || "CRV",
        type: "Cash Receipt",
        party: cr.party || cr.partyName || cr.customerName || "Customer",
        time: cr.date || cr.createdAt || new Date().toISOString(),
        amount: amt,
        amountFormatted: `+Rs. ${Math.round(amt).toLocaleString()}`,
        status: "Posted",
        isDeleted: false
      });
    }

    // Cash Payments
    for (const cp of cashPayments.slice(0, 25)) {
      if (cp.status === "Cancelled") continue;
      const amt = Number(cp.amount) || 0;
      const isExp = cp.paymentType === "expense" || !cp.partyId;
      txList.push({
        id: cp.voucherNo || cp._id,
        voucherNo: cp.voucherNo || "CPV",
        type: isExp ? "Cash Expense" : "Cash Payment",
        party: cp.party || cp.vendor || cp.account || cp.accountTitle || "Payment",
        time: cp.date || cp.createdAt || new Date().toISOString(),
        amount: amt,
        amountFormatted: `-Rs. ${Math.round(amt).toLocaleString()}`,
        status: "Posted",
        isDeleted: false
      });
    }

    // Fund Transfers
    for (const ft of fundTransfers.slice(0, 15)) {
      const amt = Number(ft.amount) || 0;
      txList.push({
        id: ft.voucherNo || ft._id,
        voucherNo: ft.voucherNo || "FT",
        type: "Fund Transfer",
        party: `${ft.sourceAccountName || "Cash"} ➜ ${ft.destinationAccountName || "Bank"}`,
        time: ft.date || ft.createdAt || new Date().toISOString(),
        amount: amt,
        amountFormatted: `Rs. ${Math.round(amt).toLocaleString()}`,
        status: "Transferred",
        isDeleted: false
      });
    }

    // Deleted Transaction Audit Logs
    for (const del of deletedLogs.slice(0, 25)) {
      const amt = Number(del.amount) || 0;
      txList.push({
        id: del._id || del.id || `del_${Math.random()}`,
        voucherNo: del.voucherNo || "AUDIT",
        type: `🗑️ DELETED: ${del.type || "Entry"}`,
        party: `${del.partyName || "Party"} (By ${del.deletedBy || "User"})`,
        time: del.deletedAt || del.createdAt || new Date().toISOString(),
        amount: amt,
        amountFormatted: `Del: Rs. ${Math.round(amt).toLocaleString()}`,
        status: "DELETED",
        isDeleted: true
      });
    }

    // Sort all transactions descending chronologically
    txList.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());

    return ok({
      transactions: txList.slice(0, 25),
      activeUsers
    });

  } catch (e: any) {
    return ok({ transactions: [], activeUsers: [] });
  }
}
