export interface DesktopUpdateProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface DesktopUpdateCompletedInfo {
  fromVersion: string;
  toVersion: string;
  verifiedAt: string;
  backupDir?: string | null;
  dataPreserved?: boolean;
}

export interface DesktopUpdateStatus {
  state:
    | "idle"
    | "checking"
    | "update-available"
    | "downloading"
    | "verifying"
    | "update-downloaded"
    | "up-to-date"
    | "error"
    | "unavailable";
  currentVersion: string;
  availableVersion: string | null;
  downloadedVersion: string | null;
  releaseDate: string | null;
  shortReleaseNotes: string | null;
  releaseNotes: string | null;
  downloadUrl: string | null;
  expectedSha256: string | null;
  verifiedSha256: string | null;
  signatureStatus: string | null;
  mandatory: boolean;
  minSupportedVersion: string | null;
  dismissedVersion: string | null;
  progress: DesktopUpdateProgress | null;
  lastCheckedAt: string | null;
  feedUrl: string | null;
  verifiedBackupDir: string | null;
  updateJustCompleted: DesktopUpdateCompletedInfo | null;
  error: string | null;
}

export interface DesktopSyncConfig {
  cloudSyncUrl: string;
  businessId: string;
  deviceId: string;
  syncSecretToken?: string;
  autoSyncEnabled: boolean;
  updatedAt?: string;
}

export interface AlhadidDesktopBridge {
  isDesktop: boolean;
  platform: string;
  openExternal: (url: string) => void;
  openDataDir: () => void;
  getAppInfo: () => Promise<{
    version: string;
    userDataDir: string;
    localDbDir: string;
    deviceId: string | null;
    syncConfig: DesktopSyncConfig | null;
    port: number;
    offlineOnly: boolean;
    updater: DesktopUpdateStatus;
  }>;
  checkForUpdates: (opts?: { showDialog?: boolean }) => Promise<{ ok: boolean; state?: DesktopUpdateStatus; error?: string }>;
  getUpdateStatus: () => Promise<DesktopUpdateStatus>;
  downloadUpdateNow: () => Promise<{ ok: boolean; state?: DesktopUpdateStatus; error?: string }>;
  installUpdateNow: () => Promise<{ ok: boolean; method?: string; reason?: string }>;
  dismissUpdate: (version?: string | null) => Promise<{ ok: boolean; state?: DesktopUpdateStatus }>;
  notifyNetworkOnline: () => Promise<{ ok: boolean; throttled?: boolean; state?: DesktopUpdateStatus }>;
  getSyncConfig: () => Promise<DesktopSyncConfig>;
  setSyncConfig: (cfg: Partial<DesktopSyncConfig>) => Promise<{ ok: boolean; config: DesktopSyncConfig }>;
  onUpdateStatus: (callback: (payload: DesktopUpdateStatus) => void) => () => void;
}

declare global {
  interface Window {
    alhadidDesktop?: AlhadidDesktopBridge;
  }
}

export {};
