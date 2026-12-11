import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, "..");
const PACKAGE_JSON_PATH = path.join(DESKTOP_DIR, "package.json");
const RELEASE_DIR = path.join(DESKTOP_DIR, "release");
const STAGING_DIR = path.join(RELEASE_DIR, "public-updates");
const INSTALLER_NAME = "Al-Hadeed-Traders-Setup.exe";
const BLOCKMAP_NAME = `${INSTALLER_NAME}.blockmap`;

function parseArgs(argv) {
  const opts = {
    version: null,
    writeVersion: false,
    build: false,
    notes: "Stability, synchronization, and auto-updater improvements.",
    shortNotes: "Reliability and sync update.",
    mandatory: false,
    minVersion: "1.0.0",
    baseUrl: process.env.ALHADID_UPDATE_BASE_URL || "",
    githubUpload: false,
    releaseDate: new Date().toISOString(),
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--version" && argv[i + 1]) opts.version = argv[++i].replace(/^v/i, "");
    else if (arg === "--write-version") opts.writeVersion = true;
    else if (arg === "--build") opts.build = true;
    else if (arg === "--notes" && argv[i + 1]) opts.notes = argv[++i];
    else if (arg === "--short-notes" && argv[i + 1]) opts.shortNotes = argv[++i];
    else if (arg === "--mandatory") opts.mandatory = true;
    else if (arg === "--optional") opts.mandatory = false;
    else if (arg === "--min-version" && argv[i + 1]) opts.minVersion = argv[++i].replace(/^v/i, "");
    else if (arg === "--base-url" && argv[i + 1]) opts.baseUrl = argv[++i].replace(/\/+$/, "");
    else if (arg === "--github-upload") opts.githubUpload = true;
    else if (arg === "--release-date" && argv[i + 1]) opts.releaseDate = argv[++i];
  }
  return opts;
}

function isValidSemver(v) {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(v || "").trim());
}

function computeHashes(filePath) {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  const sha512 = crypto.createHash("sha512").update(buf).digest("base64");
  return { size: buf.length, sha256, sha512 };
}

function inspectAuthenticodeSignature(filePath) {
  if (process.platform !== "win32") {
    return { signed: false, status: "UnsupportedPlatform", signer: null, thumbprint: null };
  }
  const escaped = filePath.replace(/'/g, "''");
  const psCmd = `$s = Get-AuthenticodeSignature -FilePath '${escaped}'; [pscustomobject]@{ Status=$s.Status.ToString(); Signer=if($s.SignerCertificate){$s.SignerCertificate.Subject}else{$null}; Thumbprint=if($s.SignerCertificate){$s.SignerCertificate.Thumbprint}else{$null} } | ConvertTo-Json -Compress`;
  const res = spawnSync("powershell", ["-NoProfile", "-Command", psCmd], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (res.status === 0 && res.stdout) {
    try {
      const parsed = JSON.parse(res.stdout.trim());
      return {
        signed: parsed.Status === "Valid",
        status: parsed.Status || "Unknown",
        signer: parsed.Signer || null,
        thumbprint: parsed.Thumbprint || null,
        verifiedAt: new Date().toISOString(),
      };
    } catch {
      // fall through
    }
  }
  return {
    signed: false,
    status: "CheckFailed",
    signer: null,
    thumbprint: null,
    verifiedAt: new Date().toISOString(),
  };
}

function runCmd(cmd, args, cwd, extraEnv = {}) {
  console.log(`> [${path.basename(cwd)}] ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...extraEnv },
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(" ")}`);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, "utf8"));
  const targetVersion = opts.version || pkg.version;

  if (!isValidSemver(targetVersion)) {
    throw new Error(`Invalid semantic version: "${targetVersion}". Expected X.Y.Z`);
  }

  if (opts.writeVersion && pkg.version !== targetVersion) {
    pkg.version = targetVersion;
    fs.writeFileSync(PACKAGE_JSON_PATH, JSON.stringify(pkg, null, 2) + "\n", "utf8");
    console.log(`[Release] Updated desktop/package.json version to ${targetVersion}`);
  }

  if (opts.build) {
    runCmd("npm", ["run", "build:exe"], DESKTOP_DIR, {
      CSC_IDENTITY_AUTO_DISCOVERY: "false",
    });
  }

  const installerPath = path.join(RELEASE_DIR, INSTALLER_NAME);
  const blockmapPath = path.join(RELEASE_DIR, BLOCKMAP_NAME);
  if (!fs.existsSync(installerPath)) {
    throw new Error(`Installer not found at ${installerPath}. Run with --build or run 'npm run build:exe' first.`);
  }

  const { size, sha256, sha512 } = computeHashes(installerPath);
  const signature = inspectAuthenticodeSignature(installerPath);

  const ghPublish = Array.isArray(pkg.build?.publish)
    ? pkg.build.publish.find((p) => p.provider === "github")
    : null;
  const defaultBaseUrl = ghPublish
    ? `https://github.com/${ghPublish.owner}/${ghPublish.repo}/releases/download/v${targetVersion}`
    : "";
  const effectiveBaseUrl = opts.baseUrl || defaultBaseUrl;
  const downloadUrl = effectiveBaseUrl ? `${effectiveBaseUrl}/${INSTALLER_NAME}` : INSTALLER_NAME;
  const blockmapUrl = effectiveBaseUrl ? `${effectiveBaseUrl}/${BLOCKMAP_NAME}` : BLOCKMAP_NAME;
  const latestYmlUrl = effectiveBaseUrl ? `${effectiveBaseUrl}/latest.yml` : "latest.yml";

  const manifest = {
    appName: pkg.build?.productName || "Al Hadeed Traders",
    appId: pkg.build?.appId || "com.alhadeedtraders.erp",
    latestVersion: targetVersion,
    releaseDate: opts.releaseDate,
    platform: "win32",
    architecture: "x64",
    installerFileName: INSTALLER_NAME,
    downloadUrl,
    blockmapUrl,
    latestYmlUrl,
    fileSize: size,
    sha256,
    sha512,
    signature,
    shortReleaseNotes: opts.shortNotes,
    releaseNotes: opts.notes,
    mandatory: opts.mandatory,
    minSupportedVersion: opts.minVersion,
    hostingProvider: opts.baseUrl ? "custom-https" : "github-releases",
  };

  const manifestPath = path.join(RELEASE_DIR, "release-manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  const latestYml = [
    `version: ${targetVersion}`,
    "files:",
    `  - url: ${INSTALLER_NAME}`,
    `    sha512: ${sha512}`,
    `    size: ${size}`,
    `path: ${INSTALLER_NAME}`,
    `sha512: ${sha512}`,
    `releaseDate: '${opts.releaseDate}'`,
    "",
  ].join("\n");
  const latestYmlPath = path.join(RELEASE_DIR, "latest.yml");
  fs.writeFileSync(latestYmlPath, latestYml, "utf8");

  fs.mkdirSync(STAGING_DIR, { recursive: true });
  fs.copyFileSync(manifestPath, path.join(STAGING_DIR, "release-manifest.json"));
  fs.copyFileSync(latestYmlPath, path.join(STAGING_DIR, "latest.yml"));
  fs.copyFileSync(installerPath, path.join(STAGING_DIR, INSTALLER_NAME));
  if (fs.existsSync(blockmapPath)) {
    fs.copyFileSync(blockmapPath, path.join(STAGING_DIR, BLOCKMAP_NAME));
  }

  console.log(`[Release] Generated ${manifestPath}`);
  console.log(`[Release] Staged distributable files in ${STAGING_DIR}`);
  console.log(`[Release] Version: ${targetVersion} | Size: ${(size / (1024 * 1024)).toFixed(2)} MB | SHA-256: ${sha256}`);
  console.log(`[Release] Signature Status: ${signature.status} (signed=${signature.signed})`);

  if (opts.githubUpload) {
    const tag = `v${targetVersion}`;
    const ghCheck = spawnSync("gh", ["--version"], { encoding: "utf8", shell: true, windowsHide: true });
    if (ghCheck.status !== 0) {
      throw new Error("GitHub CLI ('gh') is not installed. Upload files in desktop/release/public-updates/ to GitHub Releases manually or configure --base-url.");
    }
    const assets = [
      path.join(STAGING_DIR, INSTALLER_NAME),
      path.join(STAGING_DIR, "latest.yml"),
      path.join(STAGING_DIR, "release-manifest.json"),
    ];
    if (fs.existsSync(path.join(STAGING_DIR, BLOCKMAP_NAME))) {
      assets.push(path.join(STAGING_DIR, BLOCKMAP_NAME));
    }
    const existing = spawnSync("gh", ["release", "view", tag], { cwd: DESKTOP_DIR, shell: true, windowsHide: true });
    if (existing.status === 0) {
      runCmd("gh", ["release", "upload", tag, ...assets, "--clobber"], DESKTOP_DIR);
    } else {
      runCmd(
        "gh",
        ["release", "create", tag, ...assets, "--title", `Al Hadeed Traders v${targetVersion}`, "--notes", opts.notes],
        DESKTOP_DIR
      );
    }
  }
}

main();
