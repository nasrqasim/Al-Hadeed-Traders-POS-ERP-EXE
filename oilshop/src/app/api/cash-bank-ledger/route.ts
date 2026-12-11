import { ok, fail } from "@/lib/api";
import { getAllInvoices } from "@/lib/firestore/invoicesRepository";
import { 
  getAllCashReceipts, 
  getAllCashPayments, 
  getAllBankReceipts, 
  getAllBankPayments 
} from "@/lib/firestore/paymentsRepository";
import { getDocuments } from "@/lib/firestore/genericRepository";
import { calculateCashBankLedger } from "@/lib/centralizedBalanceService";

export async function GET(req: Request) {
  try {
    const [
      allInvoices,
      cashReceipts,
      bankReceipts,
      cashPayments,
      bankPayments,
      otherIncomes,
      expenses,
      accounts,
      salaryAdvances,
      salaryLoans,
      journalEntries
    ] = await Promise.all([
      getAllInvoices(),
      getAllCashReceipts(),
      getAllBankReceipts(),
      getAllCashPayments(),
      getAllBankPayments(),
      Promise.all([getDocuments("other_incomes"), getDocuments("incomes")]).then(([oi, i]) => {
        const seen = new Set<string>();
        return [...(oi || []), ...(i || [])].filter((item: any) => {
          const id = String(item._id || item.id || "");
          if (!id) return true;
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
      }),
      getDocuments("expenses"),
      getDocuments("accounts"),
      getDocuments("salary_advances"),
      getDocuments("salary_loans"),
      getDocuments("journal_entries").catch(() => [])
    ]);

    // Calculate initial opening from cash & bank accounts
    const cashBankAccounts = accounts.filter((a: any) => 
      ["cash", "bank"].includes(String(a.type || "").toLowerCase()) ||
      ["1111", "1110"].includes(a.code)
    );
    const initialOpening = cashBankAccounts.reduce((sum, a) => sum + (Number(a.openingBalance) || 0), 0);

    const { txs, closing } = calculateCashBankLedger(
      initialOpening,
      allInvoices,
      cashReceipts,
      bankReceipts,
      cashPayments,
      bankPayments,
      otherIncomes,
      expenses,
      salaryAdvances,
      salaryLoans,
      journalEntries
    );

    return ok({ 
      opening: initialOpening,
      closing,
      transactions: txs,
      cashBankAccounts
    });
  } catch (error: any) {
    console.error("Cash Bank Ledger Error:", error);
    return fail(error.message, 500);
  }
}
