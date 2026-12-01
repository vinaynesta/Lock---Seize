/**
 * A BagIt 1.0 bag (RFC 8493) streamed into a ZIP with fflate (roadmap 6.3), the on-device twin of the
 * server's BagWriter: payload files under data/, each hashed with SHA-256 as it streams, then bagit.txt,
 * bag-info.txt (with Payload-Oxum), manifest-sha256.txt and tagmanifest-sha256.txt.
 */
import { sha256 } from '@noble/hashes/sha2';
import { Zip, ZipPassThrough, strToU8 } from 'fflate';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export interface PayloadEntry {
  /** Feed the file in order; pass final = true with the last piece (may be empty). */
  push(bytes: Uint8Array, final: boolean): void;
}

export class BagZip {
  private readonly payloadSums: [string, string][] = [];
  private readonly tagSums: [string, string][] = [];
  private payloadBytes = 0;

  constructor(private readonly zip: Zip) {}

  payload(path: string): PayloadEntry {
    const bagPath = `data/${path}`;
    const entry = new ZipPassThrough(bagPath); // media is already compressed; manifests are small
    this.zip.add(entry);
    const h = sha256.create();
    return {
      push: (bytes, final) => {
        h.update(bytes);
        this.payloadBytes += bytes.length;
        entry.push(bytes, final);
        if (final) this.payloadSums.push([bagPath, hex(h.digest())]);
      },
    };
  }

  /** A small payload file in one go. */
  payloadBytesOf(path: string, bytes: Uint8Array) {
    this.payload(path).push(bytes, true);
  }

  /** Writes the tag files and ends the ZIP. Call once, after the last payload file. */
  finish(description: string, baggingDate = new Date().toISOString().slice(0, 10)) {
    this.tag('bagit.txt', 'BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n');
    this.tag(
      'bag-info.txt',
      `Source-Organization: Lock\nBagging-Date: ${baggingDate}\nExternal-Description: ${description.replace(/\n/g, ' ')}\n` +
        `Payload-Oxum: ${this.payloadBytes}.${this.payloadSums.length}\n`,
    );
    this.tag('manifest-sha256.txt', this.payloadSums.map(([p, s]) => `${s}  ${p}\n`).join(''));
    const tagManifest = new ZipPassThrough('tagmanifest-sha256.txt');
    this.zip.add(tagManifest);
    tagManifest.push(strToU8(this.tagSums.map(([p, s]) => `${s}  ${p}\n`).join('')), true);
    this.zip.end();
  }

  private tag(path: string, content: string) {
    const bytes = strToU8(content);
    const entry = new ZipPassThrough(path);
    this.zip.add(entry);
    entry.push(bytes, true);
    this.tagSums.push([path, hex(sha256(bytes))]);
  }
}

/** The offline viewer with the manifest embedded; every '<' is escaped so no text can close the script tag. */
export function viewerWith(template: string, manifestJson: string): string {
  return template.replace('__LOCK_MANIFEST__', () => manifestJson.replace(/</g, '\\u003c'));
}
