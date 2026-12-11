export interface SearchableCustomer {
  _id?: string;
  id?: string;
  code?: string;
  name?: string;
  companyName?: string;
  phone?: string;
  mobile?: string;
  city?: string;
  address?: string;
  type?: string;
  status?: string;
  isDeleted?: boolean;
  deleted?: boolean;
  balance?: number;
  creditLimit?: number;
  advanceStats?: any;
}

export function isActiveCustomer(p: any): boolean {
  if (!p) return false;
  if (p.type && String(p.type).toLowerCase() !== "customer") return false;
  if (p.isDeleted || p.deleted) return false;
  const st = String(p.status || "").toLowerCase().trim();
  if (st === "inactive" || st === "disabled" || st === "deleted") return false;
  return true;
}

function isSubsequence(needle: string, haystack: string): boolean {
  if (!needle) return true;
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (haystack[j] === needle[i]) i++;
  }
  return i === needle.length;
}

/**
 * Fast, prefix-prioritized customer search for both Offline (IndexedDB) and Online modes.
 * Searches and ranks STRICTLY by Customer Name (phonebook style):
 * - Typing "K" lines up all customers starting with "K" alphabetically first,
 *   followed by words starting with "K", then substring matches A-Z.
 */
export function rankAndFilterCustomers<T extends SearchableCustomer>(
  customers: T[],
  rawQuery: string,
  limitCount = 500
): T[] {
  const active = customers.filter(isActiveCustomer);
  const q = String(rawQuery || "").toLowerCase().trim();

  if (!q) {
    return [...active]
      .sort((a, b) => {
        const aName = String(a.name || a.companyName || "");
        const bName = String(b.name || b.companyName || "");
        const aWalk = aName.toLowerCase().includes("walk-in") ? 0 : 1;
        const bWalk = bName.toLowerCase().includes("walk-in") ? 0 : 1;
        if (aWalk !== bWalk) return aWalk - bWalk;
        return aName.localeCompare(bName);
      })
      .slice(0, limitCount);
  }

  const scored: Array<{ item: T; tier: number; nameKey: string }> = [];

  for (const c of active) {
    const name = String(c.name || "").toLowerCase().trim();
    const company = String(c.companyName || "").toLowerCase().trim();
    const primary = name || company;
    if (!primary) continue;

    let tier = 99;

    if (primary.startsWith(q) || (company && company.startsWith(q))) {
      tier = 0;
    } else if (
      primary.split(/\s+/).some((w) => w.startsWith(q)) ||
      (company && company.split(/\s+/).some((w) => w.startsWith(q)))
    ) {
      tier = 1;
    } else if (primary.includes(q) || (company && company.includes(q))) {
      tier = 2;
    } else if (q.length >= 3 && (isSubsequence(q, primary) || (company && isSubsequence(q, company)))) {
      tier = 3;
    }

    if (tier < 99) {
      scored.push({ item: c, tier, nameKey: primary });
    }
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    return a.nameKey.localeCompare(b.nameKey);
  });

  // Only keep fuzzy Tier 3 fallback hints when direct prefix/substring matches are absent
  const hasDirectMatches = scored.some((s) => s.tier <= 2);
  const filtered = hasDirectMatches ? scored.filter((s) => s.tier <= 2) : scored;

  return filtered.slice(0, limitCount).map((s) => s.item);
}
