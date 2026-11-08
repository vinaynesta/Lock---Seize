import { exifDateToIso, readPhotoMeta, stripJpegLocation } from '../exif';

/**
 * A tiny JPEG: SOI, an EXIF APP1 (big-endian TIFF: IFD0 with Orientation=6 and a GPS pointer; a GPS IFD
 * with LatitudeRef "N" inline and Latitude as three rationals stored outside the entry), an XMP APP1
 * holding a position, then SOS + scan bytes + EOI.
 */
function sampleJpeg(): { bytes: Uint8Array; latitudeAt: number } {
  const tiff: number[] = [];
  const u16 = (v: number) => tiff.push((v >> 8) & 0xff, v & 0xff);
  const u32 = (v: number) => tiff.push((v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
  // Header: "MM", 42, IFD0 at 8.
  tiff.push(0x4d, 0x4d);
  u16(42);
  u32(8);
  // IFD0 at 8: 2 entries, then next-IFD 0. Entries take 2 + 24 + 4 = 30 bytes → GPS IFD at 38.
  u16(2);
  u16(0x0112); u16(3); u32(1); u16(6); u16(0); // Orientation = 6
  u16(0x8825); u16(4); u32(1); u32(38); // GPS IFD pointer
  u32(0);
  // GPS IFD at 38: 2 entries (2 + 24 + 4 = 30 bytes) → latitude data at 68.
  u16(2);
  u16(0x0001); u16(2); u32(2); tiff.push(0x4e, 0x00, 0x00, 0x00); // GPSLatitudeRef "N"
  u16(0x0002); u16(5); u32(3); u32(68); // GPSLatitude: 3 RATIONALs at 68
  u32(0);
  // Latitude 38/1, 42/1, 50/1.
  for (const v of [38, 1, 42, 1, 50, 1]) u32(v);

  const exif = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
  const app1 = [0xff, 0xe1, ((exif.length + 2) >> 8) & 0xff, (exif.length + 2) & 0xff, ...exif];
  const xmpText = 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta exif:GPSLatitude="38,42.8N"/>';
  const xmp = Array.from(xmpText, (c) => c.charCodeAt(0));
  const app1Xmp = [0xff, 0xe1, ((xmp.length + 2) >> 8) & 0xff, (xmp.length + 2) & 0xff, ...xmp];
  const sos = [0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0xaa, 0xbb, 0xcc, 0xff, 0xd9];
  const bytes = new Uint8Array([0xff, 0xd8, ...app1, ...app1Xmp, ...sos]);
  // Offset of the latitude rationals in the whole file: SOI(2) + APP1 header(4) + "Exif\0\0"(6) + 68.
  return { bytes, latitudeAt: 2 + 4 + 6 + 68 };
}

describe('stripJpegLocation', () => {
  it('empties the GPS block and drops XMP, keeping orientation and image data', () => {
    const { bytes, latitudeAt } = sampleJpeg();
    const { bytes: out, changed } = stripJpegLocation(bytes);
    expect(changed).toBe(true);

    const text = String.fromCharCode(...out);
    expect(text).not.toContain('xap/1.0');
    expect(text).not.toContain('GPSLatitude');
    // The latitude rationals are zeroed (same offset: the EXIF segment comes first and keeps its size).
    expect(Array.from(out.subarray(latitudeAt, latitudeAt + 24)).every((b) => b === 0)).toBe(true);
    // Orientation (IFD0 entry 1, value 6) survives.
    const ifd0Entry = 2 + 4 + 6 + 8 + 2;
    expect(out[ifd0Entry]).toBe(0x01);
    expect(out[ifd0Entry + 1]).toBe(0x12);
    expect(out[ifd0Entry + 9]).toBe(6);
    // The GPS IFD now says it has no entries.
    const gpsIfd = 2 + 4 + 6 + 38;
    expect(out[gpsIfd]).toBe(0);
    expect(out[gpsIfd + 1]).toBe(0);
    // Scan data and EOI are untouched.
    expect(Array.from(out.subarray(out.length - 5))).toEqual([0xaa, 0xbb, 0xcc, 0xff, 0xd9]);
  });

  it('leaves non-JPEGs and clean JPEGs alone', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    expect(stripJpegLocation(png)).toEqual({ bytes: png, changed: false });
    const clean = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0xff, 0xd9]);
    expect(stripJpegLocation(clean).changed).toBe(false);
  });

  it('does not throw on a truncated file', () => {
    const { bytes } = sampleJpeg();
    expect(() => stripJpegLocation(bytes.subarray(0, 30))).not.toThrow();
  });
});

describe('readPhotoMeta', () => {
  it('reads flat GPS tags (Android, web)', () => {
    const meta = readPhotoMeta({
      DateTimeOriginal: '2024:06:12 18:22:01',
      GPSLatitude: 38.713889,
      GPSLatitudeRef: 'N',
      GPSLongitude: 9.133333,
      GPSLongitudeRef: 'W',
    });
    expect(meta.coordinates).toEqual({ latitude: 38.713889, longitude: -9.133333 });
    expect(meta.takenAt).toBe(new Date(2024, 5, 12, 18, 22, 1).toISOString());
  });

  it('reads nested GPS (iOS)', () => {
    const meta = readPhotoMeta({
      '{Exif}': { DateTimeOriginal: '2023:01:02 03:04:05' },
      '{GPS}': { Latitude: 33.8568, LatitudeRef: 'S', Longitude: 151.2153, LongitudeRef: 'E' },
    });
    expect(meta.coordinates).toEqual({ latitude: -33.8568, longitude: 151.2153 });
    expect(meta.takenAt).not.toBeNull();
  });

  it('ignores missing, zero or impossible values', () => {
    expect(readPhotoMeta(null)).toEqual({ takenAt: null, coordinates: null });
    expect(readPhotoMeta({ GPSLatitude: 0, GPSLongitude: 0 }).coordinates).toBeNull();
    expect(readPhotoMeta({ GPSLatitude: 95, GPSLongitude: 10 }).coordinates).toBeNull();
    expect(exifDateToIso('not a date')).toBeNull();
  });
});
