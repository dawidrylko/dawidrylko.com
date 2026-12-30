import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkBuild, declaredShareImage, imageSize } from './check-share-image-size.mjs';

const picture = (width, height, channels = 3) =>
  sharp({ create: { width, height, channels, background: { r: 200, g: 30, b: 30, alpha: 0.5 } } });

const meta = (property, content) => `<meta property="${property}" content="${content}">`;

const page = (url, width, height) =>
  meta('og:image', url) + meta('og:image:width', width) + meta('og:image:height', height);

const PICTURE_URL = 'https://example.com/zdjęcie.webp';

describe('imageSize', () => {
  it.each([
    ['png', () => picture(401, 303).png()],
    ['jpeg', () => picture(401, 303).jpeg()],
    ['progressive jpeg', () => picture(401, 303).jpeg({ progressive: true })],
    ['lossy webp', () => picture(401, 303).webp()],
    ['lossless webp', () => picture(401, 303).webp({ lossless: true })],
    ['webp with transparency', () => picture(401, 303, 4).webp()],
  ])('reads the size of a %s file', async (_name, make) => {
    expect(imageSize(await make().toBuffer())).toEqual({ width: 401, height: 303 });
  });

  it('returns null for anything else', () => {
    expect(imageSize(Buffer.alloc(0))).toBeNull();
    expect(imageSize(Buffer.from('<!doctype html><title>Not an image at all</title>'))).toBeNull();
  });
});

describe('declaredShareImage', () => {
  it('ignores a page that declares no size', () => {
    expect(declaredShareImage(meta('og:image', PICTURE_URL))).toBeNull();
  });
});

describe('checkBuild', () => {
  let dist;

  beforeEach(async () => {
    dist = await mkdtemp(join(tmpdir(), 'share-image-'));
    await mkdir(join(dist, 'post'));
    await writeFile(join(dist, 'zdjęcie.webp'), await picture(400, 400).webp().toBuffer());
  });

  afterEach(() => rm(dist, { recursive: true }));

  const check = async html => {
    await writeFile(join(dist, 'post', 'index.html'), html);
    return checkBuild(dist);
  };

  it('accepts the real size, also behind an encoded address', async () => {
    expect(await check(page(encodeURI(PICTURE_URL), 400, 400))).toEqual({ checked: 1, problems: [] });
  });

  it.each([
    ['a size larger than the file', page(PICTURE_URL, 1200, 1200), 'declares 1200x1200'],
    ['a width without a height', meta('og:image', PICTURE_URL) + meta('og:image:width', 400), 'declares 400xNaN'],
    ['a missing file', page('https://example.com/none.webp', 400, 400), 'missing from the build'],
    ['a file that is no image', page('https://example.com/post/index.html', 400, 400), 'not a readable'],
    ['a relative address', page('/none.webp', 400, 400), 'without a full og:image address'],
    ['a build that declares no size', '<title>No image</title>', 'no page declares'],
  ])('reports %s', async (_name, html, message) => {
    const { problems } = await check(html);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(message);
  });
});
