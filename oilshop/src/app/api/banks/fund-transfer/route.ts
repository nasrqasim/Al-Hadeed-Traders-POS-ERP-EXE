import { fail, ok } from "@/lib/api";
import { getDocuments, getDocumentById, updateDocument, createDocument, clearDocumentCache } from "@/lib/firestore/genericRepository";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { fromAccountId, toAccountId, amount, date, reference, narration } = body;

    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      return fail("Transfer amount must be greater than 0", 400);
    }

    if (!fromAccountId || !toAccountId) {
      return fail("Both source and destination accounts are required", 400);
    }

    if (String(fromAccountId).toLowerCase() === String(toAccountId).toLowerCase()) {
      return fail("Source and destination accounts cannot be the same", 400);
    }

    // Retrieve accounts and banks
    const [allBanks, allAccounts] = await Promise.all([
      getDocuments("banks"),
      getDocuments("accounts")
    ]);

    const isFromCash = String(fromAccountId).toLowerCase().includes("cash");
    const isToCash = String(toAccountId).toLowerCase().includes("cash");

    let fromBank = !isFromCash ? allBanks.find((b: any) => String(b._id || b.id) === String(fromAccountId)) : null;
    let toBank = !isToCash ? allBanks.find((b: any) => String(b._id || b.id) === String(toAccountId)) : null;

    const cashAccount = allAccounts.find((a: any) => 
      String(a.type || "").toLowerCase() === "cash" || 
      String(a.title || a.name || "").toLowerCase().includes("cash") ||
      a.code === "1000" || a.code === "00786"
    ) || allAccounts[0];

    // Determine available balance for source
    let fromAccountName = "Cash in Hand";
    let availableBalance = 0;

    if (isFromCash) {
      fromAccountName = cashAccount?.title || cashAccount?.name || "Cash in Hand";
      // Compute cash in hand balance
      availableBalance = Number(cashAccount?.balance || cashAccount?.openingBalance || 0);
    } else {
      if (!fromBank) return fail("Source bank account not found", 404);
      fromAccountName = fromBank.name;
      availableBalance = Number(fromBank.balance || 0);
    }

    // STRICT BALANCE VALIDATION
    if (numAmount > availableBalance) {
      return fail(
        `Insufficient Balance in ${fromAccountName}! Available balance is PKR ${availableBalance.toLocaleString()}, cannot transfer PKR ${numAmount.toLocaleString()}.`,
        400
      );
    }

    let toAccountName = isToCash ? (cashAccount?.title || "Cash in Hand") : (toBank?.name || "Destination Bank");
    if (!isToCash && !toBank) {
      return fail("Destination bank account not found", 404);
    }

    // Generate Voucher Number: FT-00001
    const existingTransfers = await getDocuments("fund_transfers");
    let attempt = existingTransfers.length + 1;
    let voucherNo = `FT-${attempt.toString().padStart(5, "0")}`;
    while (existingTransfers.some((t: any) => t.voucherNo === voucherNo)) {
      attempt++;
      voucherNo = `FT-${attempt.toString().padStart(5, "0")}`;
    }

    const txDate = date || new Date().toISOString().split("T")[0];

    // 1. Update source balance
    if (isFromCash) {
      if (cashAccount?._id) {
        await updateDocument("accounts", String(cashAccount._id), {
          balance: availableBalance - numAmount
        });
      }
    } else if (fromBank) {
      await updateDocument("banks", String(fromBank._id || fromBank.id), {
        balance: availableBalance - numAmount
      });
    }

    // 2. Update destination balance
    if (isToCash) {
      if (cashAccount?._id) {
        const destCashBal = Number(cashAccount?.balance || cashAccount?.openingBalance || 0);
        await updateDocument("accounts", String(cashAccount._id), {
          balance: destCashBal + numAmount
        });
      }
    } else if (toBank) {
      const destBankBal = Number(toBank.balance || 0);
      await updateDocument("banks", String(toBank._id || toBank.id), {
        balance: destBankBal + numAmount
      });
    }

    // 3. Create Journal Entries
    const desc = narration || `Fund transfer from ${fromAccountName} to ${toAccountName}${reference ? ` (Ref: ${reference})` : ""}`;
    
    // Debit Destination Account (Inflow)
    await createDocument("journal_entries", {
      voucherNo,
      date: txDate,
      accountCode: isToCash ? "1111" : "1110",
      accountTitle: toAccountName,
      debit: numAmount,
      credit: 0,
      remarks: desc,
      bankId: isToCash ? null : String(toBank?._id || toBank?.id),
      fromAccountId: String(fromAccountId),
      toAccountId: String(toAccountId),
      transferType: isFromCash ? "Cash-to-Bank" : isToCash ? "Bank-to-Cash" : "Bank-to-Bank",
      source: "fund_transfer"
    });

    // Credit Source Account (Outflow)
    await createDocument("journal_entries", {
      voucherNo,
      date: txDate,
      accountCode: isFromCash ? "1111" : "1110",
      accountTitle: fromAccountName,
      debit: 0,
      credit: numAmount,
      remarks: desc,
      bankId: isFromCash ? null : String(fromBank?._id || fromBank?.id),
      fromAccountId: String(fromAccountId),
      toAccountId: String(toAccountId),
      transferType: isFromCash ? "Cash-to-Bank" : isToCash ? "Bank-to-Cash" : "Bank-to-Bank",
      source: "fund_transfer"
    });

    // 4. Create Master Fund Transfer Record
    const transferRecord = await createDocument("fund_transfers", {
      voucherNo,
      date: txDate,
      fromAccountId: String(fromAccountId),
      fromAccountName,
      toAccountId: String(toAccountId),
      toAccountName,
      amount: numAmount,
      reference: reference || "",
      narration: desc,
      status: "Posted",
      createdAt: new Date().toISOString()
    });

    clearDocumentCache("banks");
    clearDocumentCache("accounts");
    clearDocumentCache("journal_entries");
    clearDocumentCache("fund_transfers");

    return ok({
      success: true,
      voucherNo,
      transfer: transferRecord,
      message: `Successfully transferred PKR ${numAmount.toLocaleString()} from ${fromAccountName} to ${toAccountName}`
    }, 201);
  } catch (error: any) {
    console.error("Fund transfer error:", error);
    return fail(error.message || "Failed to execute fund transfer", 500);
  }
}

export async function GET() {
  try {
    const transfers = await getDocuments("fund_transfers");
    transfers.sort((a: any, b: any) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
    return ok(transfers);
  } catch (error: any) {
    return fail(error.message, 500);
  }
}
