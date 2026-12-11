import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import pngToIco from "png-to-ico";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(DESKTOP_DIR, "..");
const OILSHOP_DIR = path.join(ROOT_DIR, "oilshop");
const RUNTIME_DIR = path.join(DESKTOP_DIR, "runtime");
const ASSETS_DIR = path.join(DESKTOP_DIR, "assets");

function run(cmd, args, cwd, env = {}) {
  console.log(`\n> [${path.basename(cwd)}] ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...env },
  });
  if (res.status !== 0) {
    throw new Error(`Command failed with exit code ${res.status}: ${cmd} ${args.join(" ")}`);
  }
}

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      // Never copy .env* secret files into the packaged desktop runtime
      if (/^\.env(\.|$)/i.test(entry.name)) {
        console.log(`[Security Filter] Excluded env file from runtime: ${srcPath}`);
        continue;
      }
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function scanRuntimeForLeakedSecrets(dir) {
  const forbiddenPatterns = [
    { label: "Actual PEM Private Key Body", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\\n|\r|\n)[A-Za-z0-9+/=]{16,}/ },
    { label: "Firebase Service Account Key", regex: /MIIEvQIBADAN|firebase-adminsdk-fbsvc/ },
    { label: "WhatsApp Permanent Token", regex: /EAAXuHlIcM/ },
    { label: "MongoDB Atlas URI", regex: /mongodb\+srv:\/\// },
    { label: "Dev NEXTAUTH_SECRET", regex: /mysupersecretkey123/ },
  ];

  const violations = [];
  const walk = (currentDir) => {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        if (/^\.env(\.|$)/i.test(entry.name)) {
          violations.push(`Forbidden env file present: ${fullPath}`);
          continue;
        }
        if (/\.(js|mjs|cjs|json|txt|html)$/i.test(entry.name)) {
          // Only inspect compiled server/client chunks and configs under max 15MB
          const stat = fs.statSync(fullPath);
          if (stat.size > 15 * 1024 * 1024) continue;
          const content = fs.readFileSync(fullPath, "utf8");
          for (const pat of forbiddenPatterns) {
            if (pat.regex.test(content)) {
              violations.push(`${pat.label} found in ${fullPath}`);
            }
          }
        }
      }
    }
  };

  walk(dir);
  if (violations.length > 0) {
    throw new Error(`SECURITY AUDIT FAILED - Secrets detected in desktop runtime:\n${violations.join("\n")}`);
  }
  console.log("[Security Audit] PASSED: Zero private keys, tokens, or .env secrets in desktop/runtime.");
}

async function main() {
  console.log("=== Preparing Al Hadeed Traders Windows Desktop Runtime ===");

  // 1. Prepare square 256x256 PNG & Windows ICO from existing company icon cleanly
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const srcIconPng = path.join(OILSHOP_DIR, "public", "icon-512.png");
  const destIconPng = path.join(ASSETS_DIR, "icon.png");
  const destIconIco = path.join(ASSETS_DIR, "icon.ico");
  if (!fs.existsSync(srcIconPng)) {
    throw new Error(`Missing source icon: ${srcIconPng}`);
  }
  const psScript = [
    "Add-Type -AssemblyName System.Drawing",
    `$src = [System.Drawing.Image]::FromFile('${srcIconPng.replace(/'/g, "''")}')`,
    "$bmp = New-Object System.Drawing.Bitmap 256, 256",
    "$g = [System.Drawing.Graphics]::FromImage($bmp)",
    "$g.Clear([System.Drawing.Color]::Transparent)",
    "$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic",
    "$scale = [Math]::Min(256.0 / $src.Width, 256.0 / $src.Height)",
    "$w = [int][Math]::Round($src.Width * $scale)",
    "$h = [int][Math]::Round($src.Height * $scale)",
    "$x = [int]((256 - $w) / 2)",
    "$y = [int]((256 - $h) / 2)",
    "$g.DrawImage($src, $x, $y, $w, $h)",
    `$bmp.Save('${destIconPng.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`,
    "$g.Dispose(); $bmp.Dispose(); $src.Dispose()",
  ].join("; ");
  run("powershell", ["-NoProfile", "-Command", psScript], DESKTOP_DIR);
  const icoBuf = await pngToIco(destIconPng);
  fs.writeFileSync(destIconIco, icoBuf);
  console.log(`[Icons] Generated 256x256 ${destIconPng} and ${destIconIco}`);

  // 2. Build isolated Next.js standalone bundle cleanly (without mutating Vercel builds)
  // Also ensure no leftover secrets pollute build-time standalone output
  const cleanBuildEnv = {
    ALHADID_DESKTOP_BUILD: "1",
    ALHADID_DESKTOP_MODE: "1",
    FIREBASE_PRIVATE_KEY: "",
    FIREBASE_CLIENT_EMAIL: "",
    WHATSAPP_ACCESS_TOKEN: "",
    MONGODB_URI: "",
    NEXTAUTH_SECRET: "",
  };
  run("npm", ["run", "build"], OILSHOP_DIR, cleanBuildEnv);

  // 3. Assemble clean runtime directory
  const standaloneDir = path.join(OILSHOP_DIR, ".next", "standalone");
  const staticDir = path.join(OILSHOP_DIR, ".next", "static");
  const publicDir = path.join(OILSHOP_DIR, "public");

  if (!fs.existsSync(path.join(standaloneDir, "server.js"))) {
    throw new Error(`Expected Next.js standalone server at ${path.join(standaloneDir, "server.js")}`);
  }

  console.log("[Runtime] Copying standalone server, static assets, and public files...");
  fs.rmSync(RUNTIME_DIR, { recursive: true, force: true });
  copyDirRecursive(standaloneDir, RUNTIME_DIR);
  copyDirRecursive(staticDir, path.join(RUNTIME_DIR, ".next", "static"));
  copyDirRecursive(publicDir, path.join(RUNTIME_DIR, "public"));

  // 4. Verify zero secrets or env files leaked into runtime
  scanRuntimeForLeakedSecrets(RUNTIME_DIR);

  console.log("=== Desktop Runtime Prepared Successfully ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
