/**
 * kheir-logo.png → kheir-splash-on-white.png
 * Passe le fond crème / très clair en #FFFFFF sans toucher au picto (couleurs saturées).
 */
import sharp from 'sharp';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const src = join(root, 'assets/images/kheir-logo.png');
const out = join(root, 'assets/images/kheir-splash-on-white.png');

const { data, info } = await sharp(src)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

const px = Buffer.from(data);
const w = info.width;
const h = info.height;
const ch = info.channels;

for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = (y * w + x) * ch;
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = (r + g + b) / 3;
    if (lum > 208 && max - min < 42) {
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

console.log('Écrit', out, `${w}×${h}`);
