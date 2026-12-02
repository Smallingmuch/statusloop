// Generates PNG icons for the PWA manifest from public/icon.svg.
import sharp from "sharp";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = await readFile(path.join(root, "public/icon.svg"));
const out = path.join(root, "public/icons");
await mkdir(out, { recursive: true });

await sharp(svg).resize(192, 192).png().toFile(path.join(out, "icon-192.png"));
await sharp(svg).resize(512, 512).png().toFile(path.join(out, "icon-512.png"));

// Maskable: shrink the glyph into the ~80% safe zone on a solid background.
const inner = await sharp(svg).resize(384, 384).png().toBuffer();
await sharp({
  create: {
    width: 512,
    height: 512,
    channels: 4,
    background: { r: 22, g: 163, b: 74, alpha: 1 },
  },
})
  .composite([{ input: inner, gravity: "center" }])
  .png()
  .toFile(path.join(out, "icon-maskable-512.png"));

console.log("Icons written to", out);
