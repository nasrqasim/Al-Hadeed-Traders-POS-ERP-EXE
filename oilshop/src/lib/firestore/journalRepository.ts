import {
  getDocuments,
  getDocumentById,
  createDocument,
  updateDocument,
  deleteDocument,
  where,
} from "./genericRepository";

const COLLECTION = "journalentries";

export async function getAllJournalEntries(partyId?: string) {
  if (partyId) {
    return getDocuments(COLLECTION, [where("partyId", "==", partyId)]);
  }
  return getDocuments(COLLECTION);
}

export async function getJournalEntryById(id: string) {
  return getDocumentById(COLLECTION, id);
}

export async function createJournalEntry(data: any) {
  return createDocument(COLLECTION, data);
}

export async function updateJournalEntry(id: string, data: any) {
  return updateDocument(COLLECTION, id, data);
}

export async function deleteJournalEntry(id: string) {
  return deleteDocument(COLLECTION, id);
}
