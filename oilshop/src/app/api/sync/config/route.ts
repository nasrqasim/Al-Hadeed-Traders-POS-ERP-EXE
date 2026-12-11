import { NextRequest, NextResponse } from "next/server";
import { hasActiveCloudConnection } from "@/lib/firestore/firestore";
import { SYNC_BACKUP_VERSION } from "@/lib/syncMetadata";
import {
  buildCorsHeaders,
  corsOptionsResponse,
  getRuntimeSyncConfig,
  saveRuntimeSyncConfig,
  verifySyncRequest,
} from "@/lib/syncServerHelper";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req);
}

export async function GET(req: NextRequest) {
  const cfg = getRuntimeSyncConfig();
  const hasCloudBridge = hasActiveCloudConnection();
  const remoteConfigured = Boolean(cfg.cloudSyncUrl);
  const directConfigured =
    cfg.syncTransport === "firebase-direct" || Boolean(cfg.firebaseDirectEnabled);

  const mode = hasCloudBridge
    ? "cloud-hub"
    : cfg.syncTransport === "local-only"
    ? "local-only"
    : directConfigured && !remoteConfigured
    ? "firebase-direct"
    : remoteConfigured && cfg.syncTransport !== "firebase-direct"
    ? "remote-hub"
    : directConfigured
    ? "firebase-direct"
    : "local-only";

  return NextResponse.json(
    {
      ok: true,
      mode,
      hasCloudBridge,
      remoteConfigured,
      firebaseDirectEnabled: Boolean(cfg.firebaseDirectEnabled),
      syncTransport: cfg.syncTransport || "auto",
      cloudSyncUrl: cfg.cloudSyncUrl,
      businessId: cfg.businessId,
      deviceId: cfg.deviceId,
      autoSyncEnabled: cfg.autoSyncEnabled,
      backupVersion: SYNC_BACKUP_VERSION,
      desktopMode: process.env.ALHADID_DESKTOP_MODE === "1",
    },
    { headers: buildCorsHeaders(req) }
  );
}

export async function POST(req: NextRequest) {
  const auth = await verifySyncRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ ok: false, error: auth.reason || "Unauthorized" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const updated = saveRuntimeSyncConfig({
      cloudSyncUrl: typeof body?.cloudSyncUrl === "string" ? body.cloudSyncUrl : undefined,
      businessId: typeof body?.businessId === "string" ? body.businessId : undefined,
      syncSecretToken: typeof body?.syncSecretToken === "string" ? body.syncSecretToken : undefined,
      autoSyncEnabled: typeof body?.autoSyncEnabled === "boolean" ? body.autoSyncEnabled : undefined,
      syncTransport: typeof body?.syncTransport === "string" ? body.syncTransport : undefined,
      firebaseDirectEnabled: typeof body?.firebaseDirectEnabled === "boolean" ? body.firebaseDirectEnabled : undefined,
    });

    return NextResponse.json(
      {
        ok: true,
        cloudSyncUrl: updated.cloudSyncUrl,
        businessId: updated.businessId,
        deviceId: updated.deviceId,
        autoSyncEnabled: updated.autoSyncEnabled,
        syncTransport: updated.syncTransport || "auto",
        firebaseDirectEnabled: Boolean(updated.firebaseDirectEnabled),
      },
      { headers: buildCorsHeaders(req) }
    );
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Invalid payload" }, { status: 400 });
  }
}

export const dynamic = "force-dynamic";
