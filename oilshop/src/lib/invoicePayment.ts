/**
 * Shared payment mode & paid-status classification for Al Hadeed Traders ERP invoices.
 * Keeps UI badges, FULLY PAID KPI counts, API routes, repositories, and offline cache aligned.
 */

export type ResolvedPaymentMode = "Credit" | "Bank" | "Cash";

export interface PaymentModeResult {
  mode: ResolvedPaymentMode;
  label: string;
  bankIdKey: string;
}

export function getInvoiceCustomerLabel(inv: any): string {
  if (!inv) return "";
  const fromParty =
    typeof inv.partyId === "object" && inv.partyId !== null
      ? inv.partyId.companyName || inv.partyId.name || ""
      : "";
  return String(
    fromParty ||
      inv.partyName ||
      inv.customerName ||
      inv.customer ||
      inv.vendorName ||
      inv.name ||
      inv.companyName ||
      ""
  ).trim();
}

export function isWalkInParty(invOrParty: any): boolean {
  if (!invOrParty) return true;
  const label = getInvoiceCustomerLabel(invOrParty).toLowerCase();
  if (
    label.includes("walk-in") ||
    label.includes("walking") ||
    label.includes("walk in")
  ) {
    return true;
  }
  const hasPartyRef = Boolean(
    invOrParty.partyId || invOrParty._id || invOrParty.id || invOrParty.vendorId || invOrParty.customerId
  );
  // Invoice without any customer reference and without a named label is treated as Walk-in cash counter
  return !invOrParty.partyId && !label && !hasPartyRef;
}

export function getInvoiceAmounts(inv: any) {
  const totalAmt = Number(inv?.totalAmount) || 0;
  const receivedAmt = Number(inv?.amountReceived ?? inv?.amountPaid ?? 0) || 0;
  const advAmt = inv?.useAdvance ? Number(inv?.advanceAmountUsed) || 0 : 0;
  const dueAmt = Math.max(0, totalAmt - receivedAmt - advAmt);
  return { totalAmt, receivedAmt, advAmt, dueAmt };
}

export function isInvoiceFullyPaid(inv: any): boolean {
  if (!inv) return false;
  const statusLower = String(inv.status || "").toLowerCase().trim();
  if (statusLower === "cancelled" || statusLower === "draft") return false;
  if (statusLower === "paid") return true;

  const { totalAmt, receivedAmt, advAmt, dueAmt } = getInvoiceAmounts(inv);
  if (totalAmt > 0 && dueAmt <= 0.01) {
    return true;
  }

  // Legacy Walk-in cash counter records where balance was stored explicitly as 0
  if (
    isWalkInParty(inv) &&
    totalAmt > 0 &&
    !inv.isCreditBill &&
    !inv.isOnCredit &&
    (inv.balance === 0 || (inv.balance == null && receivedAmt === 0 && advAmt === 0))
  ) {
    return true;
  }

  return false;
}

export function getInvoicePaymentMode(
  inv: any,
  banksMap?: Record<string, string>
): PaymentModeResult {
  const rawBankId =
    typeof inv?.bankId === "object" && inv.bankId !== null
      ? inv.bankId._id || inv.bankId.id
      : inv?.bankId;
  const rawAccId =
    typeof inv?.paymentAccountId === "object" && inv.paymentAccountId !== null
      ? inv.paymentAccountId._id || inv.paymentAccountId.id
      : inv?.paymentAccountId;
  const bankIdKey = String(rawBankId || rawAccId || "").trim();
  const bankIdLower = bankIdKey.toLowerCase();
  const hasBankId = Boolean(
    bankIdKey &&
      bankIdLower !== "cash" &&
      bankIdLower !== "credit" &&
      bankIdLower !== "null" &&
      bankIdLower !== "undefined"
  );

  const pmLower = String(inv?.paymentMethod || "").toLowerCase().trim();
  const ptLower = String(inv?.paymentTerms || "").toLowerCase().trim();
  const explicitBankName = String(inv?.bankName || "").trim();
  const isBankSignal =
    hasBankId ||
    Boolean(explicitBankName) ||
    pmLower === "bank" ||
    pmLower === "online" ||
    ptLower.includes("bank");

  const bankTitle =
    explicitBankName ||
    (hasBankId && banksMap ? banksMap[bankIdKey] : "") ||
    "Bank";

  const isWalkIn = isWalkInParty(inv);
  if (isWalkIn) {
    return isBankSignal
      ? { mode: "Bank", label: bankTitle, bankIdKey }
      : { mode: "Cash", label: "Cash", bankIdKey };
  }

  const { totalAmt, receivedAmt, advAmt, dueAmt } = getInvoiceAmounts(inv);
  const statusLower = String(inv?.status || "").toLowerCase().trim();

  if (totalAmt > 0) {
    if (
      dueAmt <= 0.01 &&
      (receivedAmt > 0 ||
        advAmt > 0 ||
        pmLower === "cash" ||
        isBankSignal ||
        inv?.balance === 0 ||
        statusLower === "paid")
    ) {
      return isBankSignal
        ? { mode: "Bank", label: bankTitle, bankIdKey }
        : { mode: "Cash", label: "Cash", bankIdKey };
    }
    if (dueAmt > 0.01) {
      return { mode: "Credit", label: "Credit", bankIdKey };
    }
  }

  if (isBankSignal) {
    return { mode: "Bank", label: bankTitle, bankIdKey };
  }
  if (
    inv?.isCreditBill ||
    inv?.isOnCredit ||
    pmLower === "credit" ||
    ptLower.includes("credit")
  ) {
    return { mode: "Credit", label: "Credit", bankIdKey };
  }
  return { mode: "Cash", label: "Cash", bankIdKey };
}
