#!/usr/bin/env node
/**
 * Share image size contract for the Astro build (dist/).
 *
 * Every page that declares og:image:width / og:image:height must declare the
 * size its own og:image file has. A file in a format this script cannot read,
 * and a build with no declared size at all, fail too: neither proves anything.
 *
 * Zero dependencies; runs against the built output, it does NOT rebuild.
 */

import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

function jpegSize(file) {
  let at = 2;
  while (at + 9 <= file.length && file[at] === 0xff) {
    const marker = file[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { width: file.readUInt16BE(at + 7), height: file.readUInt16BE(at + 5) };
    at += 2 + file.readUInt16BE(at + 2);
  }
  return null;
}

/** Pixel size read from the bytes of a PNG, JPEG or WebP file, or null. */
export function imageSize(file) {
  if (file.length < 30) return null;
  if (file.toString('latin1', 1, 4) === 'PNG') {
    return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
  }
  if (file[0] === 0xff && file[1] === 0xd8) return jpegSize(file);
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WEBP') return null;
  const chunk = file.toString('latin1', 12, 16);
  if (chunk === 'VP8X') return { width: file.readUIntLE(24, 3) + 1, height: file.readUIntLE(27, 3) + 1 };
  if (chunk === 'VP8 ') return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = file.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  return null;
}

/** The share image a page declares, or null when it declares no size. */
export function declaredShareImage(html) {
  const read = property => {
    const tag = html.match(new RegExp(`<meta\\b[^>]*\\bproperty="${property}"[^>]*>`))?.[0];
    return tag?.match(/\bcontent="([^"]*)"/)?.[1];
  };
  const [url, width, height] = ['og:image', 'og:image:width', 'og:image:height'].map(read);
  if (width === undefined && height === undefined) return null;
  return { url, width: Number(width), height: Number(height) };
}

/** Problems found in a build directory, with the number of pages compared. */
export async function checkBuild(dist) {
  const entries = await readdir(dist, { recursive: true, withFileTypes: true });
  const pages = entries.filter(entry => entry.isFile() && entry.name.endsWith('.html'));
  const problems = [];
  let checked = 0;
  for (const entry of pages) {
    const path = join(entry.parentPath, entry.name);
    const page = relative(dist, path);
    const declared = declaredShareImage(await readFile(path, 'utf8'));
    if (!declared) continue;
    checked += 1;
    if (!URL.canParse(declared.url)) {
      problems.push(`${page}: declares an image size without a full og:image address`);
      continue;
    }
    const image = decodeURIComponent(new URL(declared.url).pathname);
    const file = await readFile(join(dist, image)).catch(() => null);
    const actual = file && imageSize(file);
    if (!actual) {
      problems.push(
        `${page}: ${image} is ${file ? 'not a readable PNG, JPEG or WebP file' : 'missing from the build'}`,
      );
    } else if (actual.width !== declared.width || actual.height !== declared.height) {
      problems.push(
        `${page}: declares ${declared.width}x${declared.height}, ${image} is ${actual.width}x${actual.height}`,
      );
    }
  }
  if (checked === 0) problems.push('no page declares a share image size');
  return { checked, problems };
}

async function main() {
  const dist = resolve(process.argv[2] ?? join(__dirname, '../../dist'));
  const { checked, problems } = await checkBuild(dist);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`  ✗ ${problem}`);
    console.error(`\nShare image size contract failed: ${problems.length} problem(s).`);
    process.exit(1);
  }
  console.log(`  ✓ ${checked} page(s) declare the real size of their share image.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
