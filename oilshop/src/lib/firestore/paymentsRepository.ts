import {
  getDocuments,
  createDocument,
  where,
} from "./genericRepository";

export async function getAllCashReceipts(partyId?: string) {
  if (partyId) {
    return getDocuments("cashreceipts", [where("partyId", "==", partyId)]);
  }
  return getDocuments("cashreceipts");
}

export async function createCashReceipt(data: any) {
  return createDocument("cashreceipts", data);
}

export async function getAllCashPayments(partyId?: string) {
  if (partyId) {
    return getDocuments("cashpayments", [where("partyId", "==", partyId)]);
  }
  return getDocuments("cashpayments");
}

export async function createCashPayment(data: any) {
  return createDocument("cashpayments", data);
}

export async function getAllOpeningBalances() {
  return getDocuments("openingbalances");
}

export async function createOpeningBalance(data: any) {
  return createDocument("openingbalances", data);
}

export async function getAllBankReceipts(partyId?: string) {
  if (partyId) {
    return getDocuments("bankreceipts", [where("partyId", "==", partyId)]);
  }
  return getDocuments("bankreceipts");
}

export async function createBankReceipt(data: any) {
  return createDocument("bankreceipts", data);
}

export async function getAllBankPayments(partyId?: string) {
  if (partyId) {
    return getDocuments("bankpayments", [where("partyId", "==", partyId)]);
  }
  return getDocuments("bankpayments");
}

export async function createBankPayment(data: any) {
  return createDocument("bankpayments", data);
}
