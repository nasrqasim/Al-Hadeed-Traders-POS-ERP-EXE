import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { hasActiveAdminDb } from "@/lib/firestore/firestore";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  if (!hasActiveAdminDb()) {
    return NextResponse.json(
      { ok: false, reason: "firebase-admin-unavailable" },
      { status: 200 }
    );
  }

  try {
    const req = eval("require") as NodeRequire;
    const admin = req("firebase-admin") as typeof import("firebase-admin");
    if (!admin.apps.length) {
      return NextResponse.json({ ok: false, reason: "firebase-admin-uninitialized" }, { status: 200 });
    }
    const uid = String((session.user as any).id || session.user.email || session.user.name || "erp-user");
    const customToken = await admin.auth().createCustomToken(uid, {
      role: (session.user as any).role || "staff",
      businessId: process.env.ALHADID_BUSINESS_ID || "al-hadeed-traders-main",
    });
    return NextResponse.json({ ok: true, customToken, uid });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, reason: err?.message || "custom-token-unavailable" },
      { status: 200 }
    );
  }
}

export const dynamic = "force-dynamic";
