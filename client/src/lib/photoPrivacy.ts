import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { stripJpegLocation } from './exif';

/**
 * Roadmap 7.2: the uri to upload instead of a picked photo, with its location taken out. JPEGs only
 * (see exif.ts); anything else, or a file that can't be read, comes back unchanged. Runs before any hash
 * is taken, so the integrity proof covers exactly the bytes that are stored.
 */
export async function withoutLocation(uri: string, mimeType: string): Promise<string> {
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/jpg') return uri;
  try {
    if (Platform.OS === 'web') {
      const bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer());
      const { bytes: clean, changed } = stripJpegLocation(bytes);
      if (!changed) return uri;
      const copy = new Uint8Array(clean); // a plain ArrayBuffer-backed copy for Blob
      return URL.createObjectURL(new Blob([copy.buffer as ArrayBuffer], { type: 'image/jpeg' }));
    }
    const source = new File(uri);
    const { bytes: clean, changed } = stripJpegLocation(await source.bytes());
    if (!changed) return uri;
    const target = new File(Paths.cache, `photo-${Crypto.randomUUID()}.jpg`);
    target.create();
    target.write(clean);
    return target.uri;
  } catch {
    return uri; // never block an upload over this; the file is just sent as picked
  }
}
