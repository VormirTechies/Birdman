// Run with node scripts/optimize-public-images.mjs when replacing a source photo.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const images = new URL('../public/images/', import.meta.url);
const output = new URL('optimized/', images);
await mkdir(output, { recursive: true });

for (const [source, width] of [
  ['parrot_logo.png', 120],
  ['banner_hd.png'],
  ['mobile_banner.png'],
  ['gallery/sudarson-001.png'],
  ['gallery/005.jpeg', 1200],
  ['gallery/006.jpeg', 1200],
  ['gallery/014.jpeg', 1200],
]) {
  const name = source.split('/').pop().replace(/\.[^.]+$/, '.webp');
  const image = sharp(fileURLToPath(new URL(source, images))).autoOrient();
  if (width) image.resize({ width, withoutEnlargement: true });
  const options = source === 'parrot_logo.png' ? { lossless: true } : { quality: 85 };
  const result = await image.webp({ ...options, effort: 6 })
    .toFile(fileURLToPath(new URL(name, output)));
  console.log(name, result.width, result.height, result.size);
}

// Booking hero spans the viewport, unlike the homepage gallery thumbnails.
for (const id of ['004', '006', '012', '013']) {
  const source = fileURLToPath(new URL(`gallery/${id}.jpeg`, images));
  for (const variant of ['mobile', 'desktop']) {
    const image = sharp(source).autoOrient();
    if (variant === 'mobile') image.resize({ width: 1200, withoutEnlargement: true });
    const name = `booking-${variant}-${id}.webp`;
    const result = await image.webp({ quality: 82, effort: 6 })
      .toFile(fileURLToPath(new URL(name, output)));
    console.log(name, result.width, result.height, result.size);
  }
}
