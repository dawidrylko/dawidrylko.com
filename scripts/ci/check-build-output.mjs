#!/usr/bin/env node
/**
 * Build-output contract for the Astro production build (dist/).
 *
 * Asserts that the artifacts the site depends on for SEO and distribution are
 * actually emitted and well-formed. This is a fast, zero-dependency smoke test
 * that runs in CI against the uploaded build artifact — it does NOT rebuild,
 * so it never duplicates the build job's responsibility. Its job is purely the
 * "what the build must contain" contract:
 *
 *   - core pages (index, 404)
 *   - RSS feed (with an <atom:link rel="self"> and at least one <item>)
 *   - sitemap (index + first shard)
 *   - PWA manifest (valid JSON with name, colors and at least one icon)
 *   - Open Graph / Twitter Card meta on rendered HTML
 *   - X share intent links on the final x.com host, never the redirecting twitter.com
 *   - the CV PDFs compiled from resume/*.tex (gitignored, so their absence
 *     means the LaTeX build silently did not run)
 *
 * Runtime page audits (Lighthouse) and link integrity (linkinator) live in
 * separate CI jobs; this file deliberately stays at the file-contract layer.
 *
 * Exits non-zero on the first contract that fails, listing every problem found.
 */

import { readFile, readdir, access, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = resolve(__dirname, '../../dist');

const problems = [];
const fail = msg => problems.push(msg);

async function exists(relPath) {
  try {
    await access(join(OUTPUT_DIR, relPath));
    return true;
  } catch {
    return false;
  }
}

async function read(relPath) {
  return readFile(join(OUTPUT_DIR, relPath), 'utf8');
}

/** All these files must be present in the build output. */
async function checkRequiredFiles() {
  const required = ['index.html', '404.html', 'rss.xml', 'sitemap-index.xml', 'sitemap-0.xml', 'manifest.webmanifest'];
  for (const file of required) {
    if (!(await exists(file))) {
      fail(`missing required artifact: dist/${file}`);
    }
  }
}

async function checkRss() {
  if (!(await exists('rss.xml'))) return;
  const rss = await read('rss.xml');
  if (!/<item>/.test(rss)) {
    fail('rss.xml contains no <item> entries');
  }
  if (!/<atom:link[^>]*rel="self"/.test(rss)) {
    fail('rss.xml is missing its <atom:link rel="self"> element');
  }
  if (!/<enclosure\b/.test(rss)) {
    fail('rss.xml has no <enclosure> — featured-image enclosures regressed');
  }
}

async function checkManifest() {
  if (!(await exists('manifest.webmanifest'))) return;
  let manifest;
  try {
    manifest = JSON.parse(await read('manifest.webmanifest'));
  } catch (err) {
    fail(`manifest.webmanifest is not valid JSON: ${err.message}`);
    return;
  }
  if (!manifest.name) fail('manifest.webmanifest is missing "name"');
  if (!manifest.theme_color) fail('manifest.webmanifest is missing "theme_color"');
  if (!manifest.background_color) fail('manifest.webmanifest is missing "background_color"');
  if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) {
    fail('manifest.webmanifest has no icons');
  }
}

/** Social-share meta must survive on rendered HTML (Open Graph + Twitter). */
async function checkSocialMeta() {
  const requiredOg = ['og:title', 'og:description', 'og:image', 'og:url', 'og:type'];
  const requiredTwitter = ['twitter:card', 'twitter:title', 'twitter:image'];
  const pages = ['index.html', join('blog', 'index.html')];

  for (const page of pages) {
    if (!(await exists(page))) {
      fail(`cannot check social meta: dist/${page} is missing`);
      continue;
    }
    const html = await read(page);
    for (const prop of requiredOg) {
      if (!new RegExp(`property="${prop}"`).test(html)) {
        fail(`dist/${page} is missing Open Graph meta "${prop}"`);
      }
    }
    for (const name of requiredTwitter) {
      if (!new RegExp(`name="${name}"`).test(html)) {
        fail(`dist/${page} is missing Twitter Card meta "${name}"`);
      }
    }
  }
}

/**
 * Share buttons must link the X intent on its final host. twitter.com/intent answers
 * 301 to x.com, and a site audit flags every post that links a redirect.
 */
async function checkShareLinks() {
  const pages = (await readdir(OUTPUT_DIR, { recursive: true })).filter(file => file.endsWith('.html'));
  let shared = 0;
  for (const page of pages) {
    const html = await read(page);
    if (html.includes('twitter.com/intent/')) fail(`dist/${page} links the redirecting twitter.com/intent host`);
    if (html.includes('https://x.com/intent/tweet?')) shared += 1;
  }
  if (shared === 0) fail('no page links the X share intent: the share row regressed');
}

/** The critical body font must be preloaded as woff2 (LCP/CLS gate). */
async function checkFontPreload() {
  const page = 'index.html';
  if (!(await exists(page))) {
    fail(`cannot check font preload: dist/${page} is missing`);
    return;
  }
  const html = await read(page);
  const preloads = html.match(/<link[^>]*rel="preload"[^>]*>/g) ?? [];
  const fontPreloads = preloads.filter(tag => /as="font"/.test(tag) && /type="font\/woff2"/.test(tag));
  if (fontPreloads.length < 1) {
    fail(`dist/${page} should preload the body woff2 font (found ${fontPreloads.length})`);
  }
  for (const tag of fontPreloads) {
    if (!/crossorigin/.test(tag)) {
      fail(`a font preload on dist/${page} is missing the "crossorigin" attribute: ${tag}`);
    }
  }
}

/**
 * The CV PDFs are gitignored build output compiled from resume/*.tex, so unlike
 * committed assets nothing else would notice them going missing. A skipped or
 * half-finished LaTeX build would publish a /about/ page whose download links
 * 404. The size floor catches a truncated or stubbed file that still has a PDF
 * header.
 */
async function checkResumePdfs() {
  const MIN_BYTES = 10_000;
  for (const variant of ['pl', 'en']) {
    const file = `resume-${variant}.pdf`;
    if (!(await exists(file))) {
      fail(`missing CV artifact: dist/${file} (did the resume LaTeX build run?)`);
      continue;
    }
    const { size } = await stat(join(OUTPUT_DIR, file));
    if (size < MIN_BYTES) {
      fail(`dist/${file} is only ${size} bytes; expected a real PDF of at least ${MIN_BYTES}`);
      continue;
    }
    const header = (await readFile(join(OUTPUT_DIR, file))).subarray(0, 5).toString('latin1');
    if (header !== '%PDF-') {
      fail(`dist/${file} does not start with a PDF header (got ${JSON.stringify(header)})`);
    }
  }
}

async function main() {
  if (!(await exists('.'))) {
    console.error(`Build output not found at ${OUTPUT_DIR}. Run "pnpm build" first.`);
    process.exit(1);
  }

  await checkRequiredFiles();
  await checkRss();
  await checkManifest();
  await checkSocialMeta();
  await checkShareLinks();
  await checkFontPreload();
  await checkResumePdfs();

  console.log('Build-output contract (dist/)\n');
  if (problems.length > 0) {
    for (const problem of problems) console.error(`  ✗ ${problem}`);
    console.error(`\nBuild-output contract failed: ${problems.length} problem(s).`);
    process.exit(1);
  }
  console.log(
    '  ✓ core pages, RSS, sitemap, manifest, social meta, share links, body-font preload and CV PDFs all present.',
  );
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
