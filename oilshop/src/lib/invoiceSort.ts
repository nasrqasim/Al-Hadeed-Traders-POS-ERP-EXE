/**
 * Standard invoice descending comparator for Alhadid Traders ERP.
 * 
 * Ensures the most recently created or saved invoice always appears at the very top (Row #1),
 * followed by older invoices in clean sequential descending order.
 */

export function compareInvoicesDesc(a: any, b: any): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  // 1. Primary: Exact created timestamp (if available)
  const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (timeA > 0 && timeB > 0 && timeB !== timeA) {
    return timeB - timeA;
  }

  // 2. Secondary: Date field
  const dateA = a.date ? new Date(a.date).getTime() : 0;
  const dateB = b.date ? new Date(b.date).getTime() : 0;
  if (dateB !== dateA) {
    return dateB - dateA;
  }

  // 3. Fallback timestamp if one had createdAt and the other didn't
  if (timeB !== timeA) {
    return timeB - timeA;
  }

  // 4. Numeric tiebreaker: Extract digits from invoiceNo (e.g. "SI-2285" -> 2285, "INV-002275" -> 2275)
  const numA = parseInt(String(a.invoiceNo || a.docNo || "").replace(/\D/g, ""), 10) || 0;
  const numB = parseInt(String(b.invoiceNo || b.docNo || "").replace(/\D/g, ""), 10) || 0;
  if (numB !== numA) {
    return numB - numA;
  }

  // 5. String alphanumeric comparison
  const strA = String(a.invoiceNo || a.docNo || a._id || a.id || "");
  const strB = String(b.invoiceNo || b.docNo || b._id || b.id || "");
  return strB.localeCompare(strA, undefined, { numeric: true, sensitivity: "base" });
}
