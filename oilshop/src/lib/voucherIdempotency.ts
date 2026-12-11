const inFlightVoucherLocks = new Map<string, Promise<any>>();

/**
 * Normalize a voucher / receipt / invoice number for idempotent matching.
 */
export function normalizeVoucherKey(raw: unknown): string {
  const s = String(raw || "").trim().toLowerCase();
  if (!s || s === "auto-generated" || s.startsWith("temp-")) return "";
  return s;
}

/**
 * Find the next unused sequential voucher number like CRV-00419.
 */
export function findNextVoucherNo(
  existing: any[],
  prefix: string,
  fieldNames: string[] = ["voucherNo", "receiptNumber"],
  padLength = 5
): string {
  const used = new Set<string>();
  for (const row of existing) {
    for (const f of fieldNames) {
      const k = normalizeVoucherKey(row?.[f]);
      if (k) used.add(k);
    }
  }
  let attempt = existing.length + 1;
  while (true) {
    const candidate = `${prefix}-${String(attempt).padStart(padLength, "0")}`;
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
    attempt++;
  }
}

/**
 * Find an existing active (non-cancelled) voucher with the same number.
 */
export function findExistingActiveVoucher(
  existing: any[],
  voucherNo: unknown,
  fieldNames: string[] = ["voucherNo", "receiptNumber"]
): any | null {
  const target = normalizeVoucherKey(voucherNo);
  if (!target) return null;
  return (
    existing.find((row) => {
      const st = String(row?.status || "").toLowerCase();
      if (st === "cancelled" || st === "deleted" || row?.isDeleted) return false;
      return fieldNames.some((f) => normalizeVoucherKey(row?.[f]) === target);
    }) || null
  );
}

/**
 * Coalesce concurrent POST requests sharing the same lockKey so double-clicks
 * or immediate retries cannot create duplicate vouchers or journal entries.
 */
export async function withVoucherSaveLock<T>(
  lockKey: string,
  fn: () => Promise<{ record: T; isDuplicate: boolean }>
): Promise<{ record: T; isDuplicate: boolean }> {
  if (!lockKey) {
    return fn();
  }
  if (inFlightVoucherLocks.has(lockKey)) {
    const existing = await inFlightVoucherLocks.get(lockKey);
    return { record: existing.record, isDuplicate: true };
  }
  const promise = fn();
  inFlightVoucherLocks.set(lockKey, promise);
  try {
    return await promise;
  } finally {
    inFlightVoucherLocks.delete(lockKey);
  }
}
