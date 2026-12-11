import { NextRequest } from "next/server";
import { subscribeStoreChanges, getLatestStoreSeq, StoreChangeEvent } from "@/lib/firestore/fallbackStore";
import { buildCorsHeaders, corsOptionsResponse, verifySyncRequest } from "@/lib/syncServerHelper";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function GET(req: NextRequest) {
  const auth = await verifySyncRequest(req);
  if (!auth.authorized) {
    return new Response(JSON.stringify({ ok: false, error: auth.reason || "Unauthorized" }), {
      status: 403,
      headers: { "Content-Type": "application/json", ...buildCorsHeaders(req) },
    });
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const sendEvent = (eventName: string, payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`));
        } catch {}
      };

      sendEvent("connected", {
        ok: true,
        businessId: auth.cfg.businessId,
        seq: getLatestStoreSeq(),
        serverTime: new Date().toISOString(),
      });

      unsubscribe = subscribeStoreChanges((evt: StoreChangeEvent) => {
        sendEvent("change", evt);
      });

      heartbeatTimer = setInterval(() => {
        sendEvent("heartbeat", { ts: new Date().toISOString(), seq: getLatestStoreSeq() });
      }, 20000);
    },
    cancel() {
      if (unsubscribe) unsubscribe();
      if (heartbeatTimer) clearInterval(heartbeatTimer);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      ...buildCorsHeaders(req),
    },
  });
}

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
