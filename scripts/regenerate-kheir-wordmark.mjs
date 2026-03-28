/**
 * Recrée assets/images/kheir-wordmark-on-white.png à partir de kheir-logo.png
 * (grande bande → détection des lignes du mot « Kheir » → fond blanc).
 */
import sharp from 'sharp';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const logo = join(root, 'assets/images/kheir-logo.png');
const out = join(root, 'assets/images/kheir-wordmark-on-white.png');

const BAND_TOP = 415;
const BAND_HEIGHT = 360;

function isTealInk(r, g, b) {
  const lum = (r + g + b) / 3;
  return lum < 168 && b > 68 && r < 130 && g < 145;
}

function isOrangePix(r, g, b) {
  return r > 195 && g > 85 && b < 135 && r > g && g > b;
}

function rowScan(px, w, h, ch, y) {
  let teal = 0;
  let orange = 0;
  for (let x = 0; x < w; x++) {
    const i = (y * w + x) * ch;
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    if (isOrangePix(r, g, b)) orange++;
    else if (isTealInk(r, g, b)) teal++;
  }
  return { teal, orange };
}

const { data, info } = await sharp(logo)
  .extract({
    left: 0,
    top: BAND_TOP,
    width: 1024,
    height: BAND_HEIGHT,
  })
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

let px = Buffer.from(data);
let w = info.width;
let h = info.height;
const ch = info.channels;

const tealMin = Math.max(45, Math.floor(w * 0.024));

/** Du bas : crème → mot (teal net, très peu d’orange du picto). */
let y = h - 1;
while (y >= 0) {
  const { teal, orange } = rowScan(px, w, h, ch, y);
  if (teal >= tealMin && orange < 38) break;
  y--;
}
if (y < 0) {
  console.error('Aucune ligne texte détectée');
  process.exit(1);
}
let yEnd = y;
while (y >= 0) {
  const { teal, orange } = rowScan(px, w, h, ch, y);
  if (teal < tealMin * 0.35 || orange >= 42) break;
  y--;
}
let yStart = Math.max(0, y + 1);
const pad = 14;
yStart = Math.max(0, yStart - pad);
yEnd = Math.min(h - 1, yEnd + pad);

const cropH = yEnd - yStart + 1;
const cropped = Buffer.alloc(w * cropH * ch);
for (let row = 0; row < cropH; row++) {
  const src = ((yStart + row) * w) * ch;
  cropped.set(px.subarray(src, src + w * ch), row * w * ch);
}
px = cropped;
h = cropH;

for (let yy = 0; yy < h; yy++) {
  for (let x = 0; x < w; x++) {
    const i = (yy * w + x) * ch;
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = (r + g + b) / 3;
    const orangeHint = isOrangePix(r, g, b);
    if (orangeHint || (lum > 210 && max - min < 35)) {
      px[i] = 255;
      px[i + 1] = 255;
      px[i + 2] = 255;
      if (ch === 4) px[i + 3] = 255;
    }
  }
}

await sharp(px, { raw: { width: w, height: h, channels: ch } })
  .png()
  .toFile(out);

console.log('Écrit', out, `${w}×${h}`, `(lignes source ${yStart}–${yEnd} dans la bande)`);
