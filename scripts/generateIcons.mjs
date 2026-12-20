import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const ICONS_DIR = join(process.cwd(), "public", "icons");

async function renderSvg(sourceFile, outFile, size, options = {}) {
  const svg = readFileSync(join(ICONS_DIR, sourceFile));
  let pipeline = sharp(svg, { density: 384 }).resize(size, size);
  if (options.opaqueBackground) {
    pipeline = pipeline.flatten({ background: options.opaqueBackground }).removeAlpha();
  }
  await pipeline.png({ compressionLevel: 9 }).toFile(join(ICONS_DIR, outFile));
  console.log(`Generated ${outFile} (${size}x${size})`);
}

async function main() {
  await renderSvg("source-any.svg", "icon-192.v2.png", 192);
  await renderSvg("source-any.svg", "icon-512.v2.png", 512);
  await renderSvg("source-maskable.svg", "icon-maskable-512.v2.png", 512, {
    opaqueBackground: "#203d30",
  });
  await renderSvg("source-apple.svg", "apple-touch-icon.v2.png", 180, {
    opaqueBackground: "#203d30",
  });
  await renderSvg("source-monochrome.svg", "icon-monochrome-512.v2.png", 512);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
