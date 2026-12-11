import { 
  db, 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  orderBy, 
  limit,
  startAfter,
  writeBatch,
  querySnapToData, 
  snapToData,
  normalizeCollectionName
} from "./firestore";

interface GlobalRepoCache {
  docCacheStore: Record<string, { data: any[]; timestamp: number }>;
  inFlightCollectionReads: Map<string, Promise<any[]>>;
}

const gRepo = globalThis as unknown as { __alhadidDocCacheState?: GlobalRepoCache };
if (!gRepo.__alhadidDocCacheState) {
  gRepo.__alhadidDocCacheState = {
    docCacheStore: {},
    inFlightCollectionReads: new Map<string, Promise<any[]>>(),
  };
}

const docCacheStore = gRepo.__alhadidDocCacheState.docCacheStore;
const inFlightCollectionReads = gRepo.__alhadidDocCacheState.inFlightCollectionReads;
const DEFAULT_TTL_MS = 60 * 1000; // 60s cache TTL

export function clearDocumentCache(collectionName?: string) {
  if (collectionName) {
    const raw = collectionName.toLowerCase();
    const norm = normalizeCollectionName(raw).toLowerCase();
    delete docCacheStore[raw];
    delete docCacheStore[norm];
    inFlightCollectionReads.delete(raw);
    inFlightCollectionReads.delete(norm);
  } else {
    Object.keys(docCacheStore).forEach(k => delete docCacheStore[k]);
    inFlightCollectionReads.clear();
  }
}

export function getCachedCollectionIfFresh(collectionName: string): any[] | null {
  const normCol = normalizeCollectionName(collectionName).toLowerCase();
  const cached = docCacheStore[normCol] || docCacheStore[collectionName.toLowerCase()];
  if (cached && Date.now() - cached.timestamp < DEFAULT_TTL_MS) {
    return cached.data;
  }
  return null;
}

export async function getDocuments(collectionName: string, queryConstraints: any[] = []) {
  const normCol = normalizeCollectionName(collectionName).toLowerCase();
  const now = Date.now();

  if (queryConstraints.length === 0) {
    const cached = docCacheStore[normCol];
    if (cached && (now - cached.timestamp < DEFAULT_TTL_MS)) {
      return cached.data;
    }

    const inFlight = inFlightCollectionReads.get(normCol);
    if (inFlight) {
      return inFlight;
    }
  }

  const executeRead = async () => {
    try {
      const colRef = collection(db, collectionName);
      let result: any[];
      if (queryConstraints.length > 0) {
        const q = query(colRef, ...queryConstraints);
        const snap = await getDocs(q);
        result = querySnapToData(snap);
      } else {
        const snap = await getDocs(colRef);
        result = querySnapToData(snap);
        docCacheStore[normCol] = { data: result, timestamp: Date.now() };
      }
      return result;
    } catch (err: any) {
      const cached = docCacheStore[normCol];
      if (cached && cached.data) {
        console.warn(`Firestore read failed for ${collectionName} (${err?.message}). Returning stale cached data.`);
        return cached.data;
      }
      throw err;
    }
  };

  if (queryConstraints.length === 0) {
    const promise = executeRead().finally(() => {
      inFlightCollectionReads.delete(normCol);
    });
    inFlightCollectionReads.set(normCol, promise);
    return promise;
  }

  return executeRead();
}

export async function getDocumentById(collectionName: string, id: string) {
  if (!id) return null;
  const cached = getCachedCollectionIfFresh(collectionName);
  if (cached) {
    const hit = cached.find((item: any) => String(item._id || item.id) === String(id));
    if (hit) return hit;
  }
  const docRef = doc(db, collectionName, id);
  const snap = await getDoc(docRef);
  return snapToData(snap);
}

export async function createDocument(collectionName: string, data: any, customId?: string) {
  clearDocumentCache(collectionName);
  const id = customId || data._id || data.id || doc(collection(db, collectionName)).id;
  const docRef = doc(db, collectionName, String(id));
  const payload = { ...data };
  delete payload._id;
  delete payload.id;
  
  const now = new Date().toISOString();
  if (!payload.createdAt) payload.createdAt = now;
  payload.updatedAt = now;

  await setDoc(docRef, payload, { merge: true });
  return { _id: String(id), id: String(id), ...payload };
}

export async function updateDocument(collectionName: string, id: string, data: any) {
  clearDocumentCache(collectionName);
  const docRef = doc(db, collectionName, id);
  const payload = { ...data };
  delete payload._id;
  delete payload.id;
  payload.updatedAt = new Date().toISOString();
  
  await updateDoc(docRef, payload);
  return getDocumentById(collectionName, id);
}

export async function deleteDocument(collectionName: string, id: string) {
  clearDocumentCache(collectionName);
  const docRef = doc(db, collectionName, id);
  await deleteDoc(docRef);
  return { success: true, id };
}

export async function batchDeleteDocuments(collectionName: string, ids: string[]) {
  if (!ids || ids.length === 0) return { deleted: 0 };
  clearDocumentCache(collectionName);
  const uniqueIds = Array.from(new Set(ids.filter(Boolean).map(String)));
  const CHUNK_SIZE = 450; // Safely below Firestore 500-write batch limit
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch();
    for (const id of chunk) {
      batch.delete(doc(db, collectionName, id));
    }
    await batch.commit();
  }
  return { deleted: uniqueIds.length };
}

export { query, where, orderBy, limit, startAfter, writeBatch, collection, db, getDocs, doc };
