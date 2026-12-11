import {
  getDocuments,
  getDocumentById,
  createDocument,
  updateDocument,
  deleteDocument,
  where,
  limit,
} from "./genericRepository";

const COLLECTION = "parties";

export async function getAllParties(type?: "Customer" | "Vendor") {
  const all = await getDocuments(COLLECTION);
  if (type) {
    return all.filter((p: any) => p.type === type);
  }
  return all;
}

export async function getPartyById(id: string) {
  return getDocumentById(COLLECTION, id);
}

export async function getPartyByCode(code: string) {
  const list = await getDocuments(COLLECTION, [where("code", "==", code), limit(1)]);
  return list[0] || null;
}

export async function createParty(data: any) {
  return createDocument(COLLECTION, data);
}

export async function updateParty(id: string, data: any) {
  return updateDocument(COLLECTION, id, data);
}

export async function deleteParty(id: string) {
  return deleteDocument(COLLECTION, id);
}
