import { expect, it } from 'vitest';
import { downloadPhoto, photoType, preparePhoto, PHOTO_MAX_BYTES, type Picture } from './xbox-photos.js';

const jpeg = (size = 10) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
function picture(width: number, height: number, bytesPerPixel = 0.2): Picture & { resized: number[] } {
  const resized: number[] = [];
  const make = (w: number, h: number): Picture => ({
    isEmpty: () => false, getSize: () => ({ width: w, height: h }),
    resize: ({ width, height }) => { resized.push(width); return make(width, height); },
    toJPEG: quality => jpeg(Math.round(w * h * bytesPerPixel * quality / 85)),
  });
  return Object.assign(make(width, height), { resized });
}

it('recognizes JPEG, PNG and GIF by their signatures', () => {
  expect(photoType(jpeg())).toBe('jpg'); expect(photoType(png)).toBe('png');
  expect(photoType(Buffer.from('GIF89a......'))).toBe('gif'); expect(photoType(Buffer.from('RIFF....WEBP'))).toBeUndefined();
});

it('sends small JPEG and PNG files as they are', () => {
  expect(preparePhoto(png, picture(800, 600))).toEqual({ data: png.toString('base64'), fileType: 'png', width: 800, height: 600 });
});

it('shrinks large or unusual pictures to a JPEG under the size limit', () => {
  const big = picture(6000, 4000, 0.5);
  const result = preparePhoto(Buffer.from('RIFF....WEBP'), big);
  expect(result.fileType).toBe('jpg'); expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(1600);
  expect(Buffer.from(result.data, 'base64').length).toBeLessThanOrEqual(PHOTO_MAX_BYTES);
  expect(big.resized[0]).toBe(1600);
});

it('keeps GIFs whole and reads their size from the header', () => {
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([0x40, 0x01, 0xf0, 0x00]), Buffer.alloc(10)]);
  const empty: Picture = { isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }), resize: () => empty, toJPEG: () => Buffer.alloc(0) };
  expect(preparePhoto(gif, empty)).toMatchObject({ fileType: 'gif', width: 320, height: 240 });
  expect(() => preparePhoto(Buffer.concat([gif, Buffer.alloc(PHOTO_MAX_BYTES)]), empty)).toThrow('2.5 MB');
  expect(() => preparePhoto(png, empty)).toThrow('not a picture');
});

it('downloads only real pictures within the size limit', async () => {
  const fetcher = (body: Uint8Array, headers: Record<string, string> = {}) => async () => new Response(body, { headers });
  expect(await downloadPhoto('https://x/a', fetcher(jpeg()))).toMatch(/^data:image\/jpeg;base64,/);
  await expect(downloadPhoto('https://x/a', fetcher(Buffer.from('<html>')))).rejects.toThrow('not a photo');
  await expect(downloadPhoto('https://x/a', fetcher(jpeg(), { 'content-length': '99999999' }))).rejects.toThrow('too large');
  await expect(downloadPhoto('https://x/a', async () => new Response('', { status: 403 }))).rejects.toThrow('HTTP 403');
});
