import { fail, ok } from "@/lib/api";
import { getAllParties, createParty } from "@/lib/firestore/partiesRepository";
import { getAllCustomerAdvanceStatsMap, adjustManualBalancesForClosing } from "@/services/posting/invoicePostingHelper";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role;
  const normalizedRole = (role || "").toLowerCase().replace(/\s+/g, "");

  const { searchParams } = new URL(req.url);
  const typeParam = searchParams.get("type");

  let filterType: "Customer" | "Vendor" | undefined = undefined;
  if (normalizedRole === "sales_user" || normalizedRole === "salesuser" || typeParam === "customer") {
    filterType = "Customer";
  } else if (typeParam === "vendor") {
    filterType = "Vendor";
  }

  const rows = await getAllParties(filterType);

  // Optimize: single pre-aggregation pass for advanceStats across all customers
  const statsMap = await getAllCustomerAdvanceStatsMap();

  const rowsWithStats = rows.map((r: any) => {
    if (r.type === "Customer") {
      const stats = statsMap[String(r._id || r.id)] || { totalAdvance: 0, totalUsed: 0, totalRefunded: 0, remainingAdvance: 0 };
      return { ...r, advanceStats: stats };
    }
    return r;
  });

  return ok(rowsWithStats);
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const role = session?.user?.role;
    const normalizedRole = (role || "").toLowerCase().replace(/\s+/g, "");

    const body = await req.json();

    if (normalizedRole === "sales_user" || normalizedRole === "salesuser") {
      if (body.type !== "Customer") {
        return fail("Permission denied (Restricted party type)", 403);
      }
    }

    const adjustedBody = await adjustManualBalancesForClosing(null, body);
    if (adjustedBody.openingBalance && (!adjustedBody.balance || adjustedBody.balance === 0)) {
      adjustedBody.balance = adjustedBody.openingBalance;
    }

    const row = await createParty(adjustedBody);
    return ok(row, 201);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export const dynamic = "force-dynamic";
