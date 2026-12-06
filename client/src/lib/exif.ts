import type { Coordinates } from '@/api/types';

/**
 * Photo EXIF (roadmap 7.2): read a photo's date and place on the device, and take the place out of the
 * uploaded copy, so the location lives only in the memory's encrypted pin field.
 *
 * Stripping is lossless and JPEG-only: the GPS block inside EXIF is emptied in place (every other offset
 * stays valid, so orientation and the other tags survive), and XMP blocks, which can repeat the GPS
 * position, are dropped whole. Other formats (HEIC, PNG, WebP) are uploaded unchanged.
 */

export interface PhotoMeta {
  /** ISO 8601, from DateTimeOriginal (read as local time on this device), or null. */
  takenAt: string | null;
  coordinates: Coordinates | null;
}

type Exif = Record<string, unknown>;

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** "2024:06:12 18:22:01" (EXIF) → ISO 8601, interpreting it as local time as cameras record it. */
export function exifDateToIso(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const date = new Date(y, mo - 1, d, h, mi, s);
  if (Number.isNaN(date.getTime()) || y < 1826) return null;
  return date.toISOString();
}

/**
 * Date and position from the picker's `exif` object. Android and web give flat GPS tags
 * (GPSLatitude + GPSLatitudeRef); iOS nests them under "{GPS}" (Latitude + LatitudeRef).
 */
export function readPhotoMeta(exif: Exif | null | undefined): PhotoMeta {
  if (!exif) return { takenAt: null, coordinates: null };
  const exifIfd = (exif['{Exif}'] as Exif | undefined) ?? exif;
  const takenAt = exifDateToIso(exifIfd.DateTimeOriginal ?? exif.DateTimeOriginal ?? exif.DateTime);

  const gps = (exif['{GPS}'] as Exif | undefined) ?? exif;
  let lat = num(gps.Latitude ?? gps.GPSLatitude);
  let lng = num(gps.Longitude ?? gps.GPSLongitude);
  const latRef = gps.LatitudeRef ?? gps.GPSLatitudeRef;
  const lngRef = gps.LongitudeRef ?? gps.GPSLongitudeRef;
  if (lat !== null && latRef === 'S') lat = -Math.abs(lat);
  if (lng !== null && lngRef === 'W') lng = -Math.abs(lng);
  const valid = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  return {
    takenAt,
    coordinates: valid ? { latitude: Number(lat!.toFixed(6)), longitude: Number(lng!.toFixed(6)) } : null,
  };
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const XMP_PREFIX = 'http://ns.adobe.com/xap/1.0/';
const EXIF_PREFIX = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"

function startsWith(bytes: Uint8Array, at: number, prefix: number[]): boolean {
  return prefix.every((b, i) => bytes[at + i] === b);
}

function startsWithText(bytes: Uint8Array, at: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

/** Empties the GPS IFD of the TIFF structure that starts at `tiff` (inside an EXIF APP1 segment). */
function emptyGpsIfd(out: Uint8Array, tiff: number, end: number): boolean {
  const little = out[tiff] === 0x49 && out[tiff + 1] === 0x49;
  const big = out[tiff] === 0x4d && out[tiff + 1] === 0x4d;
  if (!little && !big) return false;
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const u16 = (p: number) => view.getUint16(p, little);
  const u32 = (p: number) => view.getUint32(p, little);
  const inside = (p: number, len: number) => p >= tiff && p + len <= end;

  const ifd0 = tiff + u32(tiff + 4);
  if (!inside(ifd0, 2)) return false;
  const count0 = u16(ifd0);
  let gpsIfd = -1;
  for (let i = 0; i < count0; i++) {
    const entry = ifd0 + 2 + i * 12;
    if (!inside(entry, 12)) return false;
    if (u16(entry) === 0x8825) gpsIfd = tiff + u32(entry + 8);
  }
  if (gpsIfd < 0 || !inside(gpsIfd, 2)) return false;

  const n = u16(gpsIfd);
  for (let i = 0; i < n; i++) {
    const entry = gpsIfd + 2 + i * 12;
    if (!inside(entry, 12)) break;
    const size = (TYPE_SIZE[u16(entry + 2)] ?? 1) * u32(entry + 4);
    if (size > 4) {
      const data = tiff + u32(entry + 8);
      if (inside(data, size)) out.fill(0, data, data + size);
    }
    out.fill(0, entry, entry + 12);
  }
  // An empty IFD: zero entries, and (the old first entry's bytes, now zero) no next IFD.
  view.setUint16(gpsIfd, 0, little);
  return n > 0;
}

/**
 * A copy of a JPEG without its location: GPS emptied in EXIF, XMP removed. Returns the input unchanged
 * when it isn't a JPEG or has nothing to remove. Never throws on odd files: a parse problem means the
 * bytes are left as they are.
 */
export function stripJpegLocation(input: Uint8Array): { bytes: Uint8Array; changed: boolean } {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) return { bytes: input, changed: false };
  const out = new Uint8Array(input);
  const keep: [number, number][] = [[0, 2]];
  let changed = false;
  let p = 2;
  try {
    while (p + 4 <= out.length) {
      if (out[p] !== 0xff) break;
      const marker = out[p + 1];
      if (marker === 0xda || marker === 0xd9) {
        keep.push([p, out.length]); // start of scan: image data to the end, untouched
        p = out.length;
        break;
      }
      const length = (out[p + 2] << 8) | out[p + 3];
      const segEnd = p + 2 + length;
      if (length < 2 || segEnd > out.length) break;
      const data = p + 4;
      if (marker === 0xe1 && startsWithText(out, data, XMP_PREFIX)) {
        changed = true; // drop the whole XMP segment
      } else {
        if (marker === 0xe1 && startsWith(out, data, EXIF_PREFIX)) {
          changed = emptyGpsIfd(out, data + 6, segEnd) || changed;
        }
        keep.push([p, segEnd]);
      }
      p = segEnd;
    }
    if (p < out.length) keep.push([p, out.length]);
  } catch {
    return { bytes: input, changed: false };
  }
  if (!changed) return { bytes: input, changed: false };
  const total = keep.reduce((n, [a, b]) => n + (b - a), 0);
  const result = new Uint8Array(total);
  let at = 0;
  for (const [a, b] of keep) {
    result.set(out.subarray(a, b), at);
    at += b - a;
  }
  return { bytes: result, changed: true };
}
