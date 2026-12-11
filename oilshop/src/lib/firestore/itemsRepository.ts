import {
  getDocuments,
  createDocument,
  updateDocument,
  deleteDocument,
} from "./genericRepository";

const ITEMS_COLLECTION = "items";
const CATS_COLLECTION = "categories";

export async function getAllItems() {
  return getDocuments(ITEMS_COLLECTION);
}

export async function getItemById(id: string) {
  const all = await getDocuments(ITEMS_COLLECTION);
  return all.find((i: any) => String(i._id || i.id) === String(id)) || null;
}

export async function getItemByCode(code: string) {
  const all = await getDocuments(ITEMS_COLLECTION);
  return all.find((i: any) => i.code === code) || null;
}

export async function createItem(data: any) {
  return createDocument(ITEMS_COLLECTION, data);
}

export async function updateItem(id: string, data: any) {
  return updateDocument(ITEMS_COLLECTION, id, data);
}

export async function deleteItem(id: string) {
  return deleteDocument(ITEMS_COLLECTION, id);
}

export async function getAllCategories() {
  return getDocuments(CATS_COLLECTION);
}

export async function getCategoryById(id: string) {
  const all = await getDocuments(CATS_COLLECTION);
  return all.find((c: any) => String(c._id || c.id) === String(id)) || null;
}

export async function createCategory(data: any) {
  return createDocument(CATS_COLLECTION, data);
}
