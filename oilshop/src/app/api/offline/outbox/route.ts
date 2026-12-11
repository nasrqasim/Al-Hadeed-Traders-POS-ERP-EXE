import { NextRequest, NextResponse } from "next/server";
import { ackLocalOutbox, getLocalOutbox } from "@/lib/firestore/fallbackStore";
import { isLoopbackRequest } from "@/lib/syncServerHelper";

export async function GET(req: NextRequest) {
  if (!isLoopbackRequest(req)) {
    return NextResponse.json({ ok: false, error: "Forbidden: loopback only" }, { status: 403 });
  }
  const operations = getLocalOutbox();
  return NextResponse.json({
    ok: true,
    count: operations.length,
    operations,
  });
}

export async function POST(req: NextRequest) {
  if (!isLoopbackRequest(req)) {
    return NextResponse.json({ ok: false, error: "Forbidden: loopback only" }, { status: 403 });
  }
  try {
    const body = await req.json();
    const ackedOpIds = Array.isArray(body?.ackedOpIds) ? body.ackedOpIds : [];
    const removed = ackLocalOutbox(ackedOpIds);
    return NextResponse.json({
      ok: true,
      removed,
      remaining: getLocalOutbox().length,
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Invalid payload" }, { status: 400 });
  }
}

export const dynamic = "force-dynamic";
