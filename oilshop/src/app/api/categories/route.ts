import { fail, ok } from "@/lib/api";
import { getAllCategories, createCategory } from "@/lib/firestore/itemsRepository";

const DEFAULT_CUSTOMER_CATEGORIES = [
  "Cash Customer",
  "Credit Customer",
  "Cash Customer (Jama)",
  "Credit Customer (Counter)",
  "Credit Customer Max",
  "Credit Customer (Haji Gul)",
  "Credit Customer (Makkah)",
  "Credit Customer (Radbook)"
];

const DEFAULT_VENDOR_CATEGORIES = [
  "General Supplier",
  "Oil Companies",
  "Spare Parts / Filters",
  "Local Distributors",
  "Import Suppliers",
  "Cash Vendor",
  "Credit Vendor"
];

/**
 * Determine if a category matches the requested type.
 * Supports both the old `type` field and the new `categoryType` field.
 *   - type=customer  →  c.type === "customer" OR c.categoryType === "CUSTOMER"
 *   - type=vendor    →  c.type === "vendor"   OR c.categoryType === "VENDOR"
 *   - type=item      →  c.type in ("main","sub","item") OR c.categoryType === "ITEM"
 *   - (no type)      →  return ONLY item categories (main/sub) for backward compatibility
 */
function matchesType(c: any, requestedType: string): boolean {
  const t = (c.type || "").toLowerCase();
  const ct = (c.categoryType || "").toUpperCase();
  const req = requestedType.toLowerCase();

  if (req === "customer") {
    return t === "customer" || ct === "CUSTOMER";
  }
  if (req === "vendor") {
    return t === "vendor" || ct === "VENDOR";
  }
  // For item type requests (or type=main/sub for items page)
  if (req === "item" || req === "main" || req === "sub") {
    return t === "main" || t === "sub" || t === "item" || ct === "ITEM";
  }
  return t === req;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const type = url.searchParams.get("type");
    let rows = await getAllCategories();

    if (type) {
      const filtered = rows.filter((c: any) => matchesType(c, type));
      if (filtered.length === 0) {
        // Auto-seed default categories if none exist yet for this party type
        if (type === "customer") {
          const seeded = await Promise.all(
            DEFAULT_CUSTOMER_CATEGORIES.map((name) =>
              createCategory({ name, type: "customer", categoryType: "CUSTOMER" })
            )
          );
          return ok(seeded);
        } else if (type === "vendor") {
          const seeded = await Promise.all(
            DEFAULT_VENDOR_CATEGORIES.map((name) =>
              createCategory({ name, type: "vendor", categoryType: "VENDOR" })
            )
          );
          return ok(seeded);
        }
      }
      return ok(filtered);
    }

    // When no type filter is specified, return ONLY item categories (main/sub)
    // This is used by the Items page, ItemModal, InventoryChart, etc.
    const itemCats = rows.filter((c: any) => {
      const t = (c.type || "").toLowerCase();
      const ct = (c.categoryType || "").toUpperCase();
      return t === "main" || t === "sub" || t === "item" || ct === "ITEM";
    });
    return ok(itemCats);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (!body.name || !body.name.trim()) {
      return fail("Category name is required");
    }

    // Determine the categoryType from the type field
    const typeVal = (body.type || "item").toLowerCase();
    let categoryType = "ITEM";
    if (typeVal === "customer") categoryType = "CUSTOMER";
    else if (typeVal === "vendor") categoryType = "VENDOR";
    else categoryType = "ITEM";

    const payload = {
      name: body.name.trim(),
      type: body.type || "item",
      categoryType,
      parentId: body.parentId || null,
      code: body.code || "",
      description: body.description || ""
    };
    const row = await createCategory(payload);
    return ok(row, 201);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export const dynamic = "force-dynamic";
