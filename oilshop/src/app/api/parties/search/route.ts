import { ok } from "@/lib/api";
import { getDocuments } from "@/lib/firestore/genericRepository";
import { rankAndFilterCustomers } from "@/lib/partySearch";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q") || "";

    const allParties = await getDocuments("parties");
    const ranked = rankAndFilterCustomers(allParties, q, 100);

    return ok(ranked);
  } catch (error: any) {
    console.error("Parties search error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export const dynamic = "force-dynamic";
