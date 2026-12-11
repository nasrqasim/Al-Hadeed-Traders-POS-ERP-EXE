import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { normalizeCollectionName } from "@/lib/firestore/firestore";

export type SyncTransportMode = "auto" | "firebase-direct" | "remote-hub" | "local-only";

export interface RuntimeSyncConfig {
  cloudSyncUrl: string;
  businessId: string;
  deviceId: string;
  syncSecretToken: string;
  autoSyncEnabled: boolean;
  syncTransport?: SyncTransportMode;
  firebaseDirectEnabled?: boolean;
}

function getFsPath(): { fs: typeof import("fs"); path: typeof import("path") } | null {
  if (typeof window !== "undefined") return null;
  try {
    const req = eval("require") as NodeRequire;
    return {
      fs: req("fs") as typeof import("fs"),
      path: req("path") as typeof import("path"),
    };
  } catch {
    return null;
  }
}

export function getRuntimeSyncConfig(): RuntimeSyncConfig {
  const envCloudUrl = (process.env.ALHADID_CLOUD_SYNC_URL || "").trim().replace(/\/+$/, "");
  const envBusinessId = (process.env.ALHADID_BUSINESS_ID || "al-hadeed-traders-main").trim();
  const envDeviceId = (process.env.ALHADID_DEVICE_ID || "cloud-hub").trim();
  const envSecret = (process.env.ALHADID_SYNC_SECRET || "").trim();
  const envTransport = (process.env.ALHADID_SYNC_TRANSPORT || "auto").trim() as SyncTransportMode;

  const defaults: RuntimeSyncConfig = {
    cloudSyncUrl: envCloudUrl,
    businessId: envBusinessId,
    deviceId: envDeviceId,
    syncSecretToken: envSecret,
    autoSyncEnabled: true,
    syncTransport: envTransport,
    firebaseDirectEnabled: process.env.ALHADID_FIREBASE_DIRECT === "1",
  };

  const dataDir = process.env.ALHADID_DATA_DIR;
  const mods = getFsPath();
  if (!dataDir || !mods) return defaults;

  try {
    const cfgPath = mods.path.join(dataDir, "sync-config.json");
    if (mods.fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(mods.fs.readFileSync(cfgPath, "utf8"));
      const preferDiskConfig = process.env.ALHADID_DESKTOP_MODE === "1";
      const parsedUrl = typeof parsed?.cloudSyncUrl === "string" ? parsed.cloudSyncUrl.trim().replace(/\/+$/, "") : "";
      const parsedSecret = typeof parsed?.syncSecretToken === "string" ? parsed.syncSecretToken.trim() : "";
      const rawTransport = String(parsed?.syncTransport || envTransport || "auto").trim();
      const validTransport: SyncTransportMode =
        rawTransport === "firebase-direct" || rawTransport === "remote-hub" || rawTransport === "local-only"
          ? rawTransport
          : "auto";
      return {
        cloudSyncUrl: preferDiskConfig ? (typeof parsed?.cloudSyncUrl === "string" ? parsedUrl : envCloudUrl) : (envCloudUrl || parsedUrl),
        businessId: String(parsed?.businessId || envBusinessId).trim(),
        deviceId: String(parsed?.deviceId || envDeviceId).trim(),
        syncSecretToken: preferDiskConfig ? (typeof parsed?.syncSecretToken === "string" ? parsedSecret : envSecret) : (envSecret || parsedSecret),
        autoSyncEnabled: parsed?.autoSyncEnabled !== false,
        syncTransport: validTransport,
        firebaseDirectEnabled:
          typeof parsed?.firebaseDirectEnabled === "boolean"
            ? parsed.firebaseDirectEnabled
            : validTransport === "firebase-direct" || defaults.firebaseDirectEnabled,
      };
    }
  } catch {
    // ignore invalid config JSON
  }
  return defaults;
}

export function saveRuntimeSyncConfig(patch: Partial<RuntimeSyncConfig>): RuntimeSyncConfig {
  const current = getRuntimeSyncConfig();
  const next: RuntimeSyncConfig = {
    ...current,
    ...(typeof patch.cloudSyncUrl === "string"
      ? { cloudSyncUrl: patch.cloudSyncUrl.trim().replace(/\/+$/, "") }
      : {}),
    ...(typeof patch.businessId === "string" && patch.businessId.trim()
      ? { businessId: patch.businessId.trim() }
      : {}),
    ...(typeof patch.syncSecretToken === "string"
      ? { syncSecretToken: patch.syncSecretToken.trim() }
      : {}),
    ...(typeof patch.autoSyncEnabled === "boolean"
      ? { autoSyncEnabled: patch.autoSyncEnabled }
      : {}),
    ...(typeof patch.syncTransport === "string"
      ? { syncTransport: patch.syncTransport }
      : {}),
    ...(typeof patch.firebaseDirectEnabled === "boolean"
      ? { firebaseDirectEnabled: patch.firebaseDirectEnabled }
      : {}),
  };

  const dataDir = process.env.ALHADID_DATA_DIR;
  const mods = getFsPath();
  if (dataDir && mods) {
    try {
      const cfgPath = mods.path.join(dataDir, "sync-config.json");
      const tmpPath = cfgPath + ".tmp";
      mods.fs.writeFileSync(
        tmpPath,
        JSON.stringify({ ...next, updatedAt: new Date().toISOString() }, null, 2),
        "utf8"
      );
      mods.fs.renameSync(tmpPath, cfgPath);
    } catch {
      // ignore disk failure
    }
  }
  return next;
}

export function buildCorsHeaders(req?: NextRequest): Record<string, string> {
  const origin = req?.headers.get("origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Alhadid-Business-Id, X-Alhadid-Device-Id, X-Alhadid-Sync-Secret, X-Sync-Origin, Cache-Control, Pragma",
    "Cache-Control": "no-store, no-cache, must-revalidate",
  };
}

export function corsOptionsResponse(req: NextRequest): NextResponse {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function verifySyncRequest(
  req: NextRequest
): Promise<{ authorized: boolean; reason?: string; cfg: RuntimeSyncConfig }> {
  const cfg = getRuntimeSyncConfig();

  const reqBusinessId =
    req.headers.get("x-alhadid-business-id") ||
    req.nextUrl.searchParams.get("businessId") ||
    "";
  if (reqBusinessId && reqBusinessId !== cfg.businessId) {
    return { authorized: false, reason: "business-id-mismatch", cfg };
  }

  // Same-origin logged-in NextAuth user is always authorized
  try {
    const session = await getServerSession(authOptions);
    if (session?.user) {
      return { authorized: true, cfg };
    }
  } catch {
    // non-session sync header auth below
  }

  const headerSecret =
    req.headers.get("x-alhadid-sync-secret") ||
    (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim() ||
    req.nextUrl.searchParams.get("syncSecret") ||
    "";

  if (cfg.syncSecretToken) {
    if (headerSecret && headerSecret === cfg.syncSecretToken) {
      return { authorized: true, cfg };
    }
    return { authorized: false, reason: "invalid-sync-secret", cfg };
  }

  // Require matching businessId header/query or local loopback request when no shared secret is configured
  const host = req.headers.get("host") || "";
  const isLoopback = host.startsWith("127.0.0.1") || host.startsWith("localhost");
  if (isLoopback || reqBusinessId === cfg.businessId) {
    return { authorized: true, cfg };
  }

  return { authorized: false, reason: "missing-business-authorization", cfg };
}

export function isLoopbackRequest(req: NextRequest): boolean {
  const host = (req.headers.get("host") || "").toLowerCase();
  const fwd = (req.headers.get("x-forwarded-for") || "").toLowerCase();
  const isLocalHost = host.startsWith("127.0.0.1") || host.startsWith("localhost");
  const isLocalFwd = !fwd || fwd.startsWith("127.0.0.1") || fwd === "::1";
  return isLocalHost && isLocalFwd;
}

export function canonicalizeCol(col: string): string {
  return normalizeCollectionName(col).toLowerCase().replace(/[^a-z0-9_]/g, "");
}
