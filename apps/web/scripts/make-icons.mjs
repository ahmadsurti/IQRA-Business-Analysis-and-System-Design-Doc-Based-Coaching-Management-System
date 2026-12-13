// Generates the PNG icons the PWA manifest and iOS need from one source design. Run: pnpm --filter @iqra/web icons
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
await mkdir(out, { recursive: true });

const mark = (fg, line) => `
  <rect x="236" y="116" width="40" height="248" rx="20" fill="${fg}"/>
  <path d="M148 410h216" stroke="${line}" stroke-width="24" stroke-linecap="round"/>`;
const svg = (bg, rx, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg ? `<rect width="512" height="512" rx="${rx}" fill="${bg}"/>` : ''}${body}</svg>`;

const rounded = svg('#0f1f3d', 112, mark('#f8cd5c', '#f2a900'));
const fullBleed = svg('#0f1f3d', 0, mark('#f8cd5c', '#f2a900'));
// Android notification badge: monochrome on transparent.
const badge = svg(null, 0, mark('#ffffff', '#ffffff'));

const jobs = [
  ['icon-192.png', rounded, 192],
  ['icon-512.png', rounded, 512],
  ['maskable-512.png', fullBleed, 512], // full-bleed: the OS applies its own mask
  ['apple-touch-icon.png', fullBleed, 180], // iOS rounds the corners itself
  ['badge.png', badge, 96],
];
for (const [name, source, size] of jobs) {
  await sharp(Buffer.from(source)).resize(size, size).png().toFile(join(out, name));
  console.log('wrote', name);
}
await writeFile(
  join(out, 'icon.svg'),
  rounded.replace('<svg ', '<svg role="img" aria-label="IQRA" '),
);
console.log('wrote icon.svg');
