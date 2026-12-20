import { readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const ICONS_DIR = join(process.cwd(), "public", "icons");

function expectedSizeForFile(filename) {
  if (filename.startsWith("apple-touch-icon")) return 180;
  if (filename.includes("192")) return 192;
  if (filename.includes("512")) return 512;
  return null;
}

async function checkIcon(filename) {
  const fullPath = join(ICONS_DIR, filename);
  const img = sharp(fullPath);
  const meta = await img.metadata();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });

  const expected = expectedSizeForFile(filename);
  if (expected !== null && (info.width !== expected || info.height !== expected)) {
    throw new Error(`${filename}: expected ${expected}x${expected}, got ${info.width}x${info.height}`);
  }

  const requiresOpaque = filename.includes("apple") || filename.includes("maskable");
  if (requiresOpaque && (meta.hasAlpha || info.channels !== 3)) {
    throw new Error(`${filename}: expected opaque RGB without alpha, got channels=${info.channels} hasAlpha=${meta.hasAlpha}`);
  }

  const totalPixels = info.width * info.height;
  if (filename.includes("monochrome")) {
    if (!meta.hasAlpha || info.channels !== 4) {
      throw new Error(`${filename}: expected RGBA with transparency, got channels=${info.channels}`);
    }
    let whiteCount = 0;
    let opaqueCount = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a > 128) {
        opaqueCount++;
        if (r >= 220 && g >= 220 && b >= 220) whiteCount++;
      }
    }
    const pct = (whiteCount / totalPixels) * 100;
    if (pct < 3 || pct > 25) {
      throw new Error(`${filename}: white glyph pixel coverage ${pct.toFixed(2)}% outside [3%, 25%]`);
    }
    if (opaqueCount / totalPixels > 0.35) {
      throw new Error(`${filename}: monochrome icon appears to have an opaque background`);
    }
    return `${filename}: ${info.width}x${info.height} RGBA white=${pct.toFixed(2)}%`;
  }

  let goldCount = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = info.channels === 4 ? data[i + 3] : 255;
    if (a > 128 && Math.abs(r - 0xe1) <= 45 && Math.abs(g - 0xa8) <= 45 && Math.abs(b - 0x47) <= 45) {
      goldCount++;
    }
  }
  const goldPct = (goldCount / totalPixels) * 100;
  if (goldPct < 3 || goldPct > 25) {
    throw new Error(`${filename}: gold pixel coverage ${goldPct.toFixed(2)}% outside [3%, 25%] (blob guard)`);
  }
  return `${filename}: ${info.width}x${info.height} ch=${info.channels} gold=${goldPct.toFixed(2)}%`;
}

async function main() {
  const pngs = readdirSync(ICONS_DIR).filter((name) => name.endsWith(".png")).sort();
  if (pngs.length === 0) {
    throw new Error("No PNG icons found in public/icons/");
  }
  const required = [
    "icon-192.v2.png",
    "icon-512.v2.png",
    "icon-maskable-512.v2.png",
    "icon-monochrome-512.v2.png",
    "apple-touch-icon.v2.png",
  ];
  for (const req of required) {
    if (!pngs.includes(req)) {
      throw new Error(`Missing required versioned icon: ${req}`);
    }
  }
  const summaries = [];
  for (const file of pngs) {
    summaries.push(await checkIcon(file));
  }
  console.log("Icon verification passed:\n  " + summaries.join("\n  "));
}

main().catch((err) => {
  console.error("Icon verification failed:", err.message || err);
  process.exit(1);
});
