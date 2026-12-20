/** Pictures sent and received in Xbox messages. */
export const PHOTO_MAX_BYTES = 2_500_000;
const MAX_SIDE = 1600, PASSTHROUGH_SIDE = 4096, DOWNLOAD_LIMIT = 12_000_000;
export type PhotoType = 'jpg' | 'png' | 'gif';
export type OutgoingPhoto = { data: string; fileType: PhotoType; width: number; height: number };
/** The parts of Electron's NativeImage this module uses. */
export type Picture = {
  isEmpty(): boolean;
  getSize(): { width: number; height: number };
  resize(options: { width: number; height: number; quality?: 'good' | 'better' | 'best' }): Picture;
  toJPEG(quality: number): Buffer;
};

export function photoType(bytes: Uint8Array): PhotoType | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)) return 'png';
  if (String.fromCharCode(...bytes.subarray(0, 6)) === 'GIF87a' || String.fromCharCode(...bytes.subarray(0, 6)) === 'GIF89a') return 'gif';
}

/**
 * Small JPEG, PNG and GIF files are sent as they are (GIFs keep their
 * animation); anything else is shrunk and re-encoded as JPEG.
 */
export function preparePhoto(bytes: Buffer, picture: Picture): OutgoingPhoto {
  const type = photoType(bytes);
  // Electron cannot decode GIFs everywhere; send them as they are, animation included.
  if (type === 'gif') {
    const width = bytes.readUInt16LE(6), height = bytes.readUInt16LE(8);
    if (bytes.length < 13 || !width || !height || Math.max(width, height) > 8192) throw Error('That GIF could not be read.');
    if (bytes.length > PHOTO_MAX_BYTES) throw Error('GIFs must be 2.5 MB or smaller to send.');
    return { data: bytes.toString('base64'), fileType: 'gif', width, height };
  }
  if (picture.isEmpty()) throw Error('That file is not a picture Nexus can read.');
  const { width, height } = picture.getSize();
  if (!width || !height) throw Error('That file is not a picture Nexus can read.');
  if (type && bytes.length <= PHOTO_MAX_BYTES && Math.max(width, height) <= PASSTHROUGH_SIDE)
    return { data: bytes.toString('base64'), fileType: type, width, height };
  for (const side of [MAX_SIDE, 1200, 900, 640]) {
    const scale = Math.min(1, side / Math.max(width, height));
    const sized = scale < 1 ? picture.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' }) : picture;
    for (const quality of [85, 70]) {
      const jpeg = sized.toJPEG(quality);
      if (jpeg.length && jpeg.length <= PHOTO_MAX_BYTES) { const size = sized.getSize(); return { data: jpeg.toString('base64'), fileType: 'jpg', width: size.width, height: size.height }; }
    }
  }
  throw Error('That picture is too large to send.');
}

export const photoMime = (type: PhotoType) => type === 'jpg' ? 'image/jpeg' : `image/${type}`;

/** Download a received photo as a data URL, checking its size and signature. */
export async function downloadPhoto(url: string, fetcher: (url: string, init: RequestInit) => Promise<Response>, signal?: AbortSignal): Promise<string> {
  const response = await fetcher(url, { redirect: 'follow', credentials: 'omit', signal });
  if (!response.ok) throw Error(`The photo could not be downloaded (HTTP ${response.status}).`);
  if (Number(response.headers.get('content-length') ?? 0) > DOWNLOAD_LIMIT) throw Error('The photo is too large to show.');
  const reader = response.body?.getReader(); if (!reader) throw Error('The photo could not be downloaded.');
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length; if (size > DOWNLOAD_LIMIT) { await reader.cancel().catch(() => {}); throw Error('The photo is too large to show.'); }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks), type = photoType(bytes);
  if (!type) throw Error('Xbox returned something that is not a photo.');
  return `data:${photoMime(type)};base64,${bytes.toString('base64')}`;
}
