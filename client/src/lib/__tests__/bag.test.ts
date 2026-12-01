/// <reference types="jest" />

import { sha256 } from '@noble/hashes/sha2';
import { strFromU8, strToU8, unzipSync, Zip } from 'fflate';

import { BagZip, viewerWith } from '../bag';
import { MANIFEST_SCHEMA, VIEWER_HTML } from '../exportAssets';

/* eslint-disable @typescript-eslint/no-require-imports */
const { readFileSync }: { readFileSync: (p: string, e: string) => string } = require('node:fs');
const { join }: { join: (...p: string[]) => string } = require('node:path');
declare const __dirname: string;
/* eslint-enable @typescript-eslint/no-require-imports */

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Roadmap 6.3: on-device archives are valid BagIt bags with the same viewer and schema as the server's. */
describe('BagIt archive', () => {
  test('payload checksums, Payload-Oxum and the tag manifest are right; files stream in pieces', () => {
    const chunks: Uint8Array[] = [];
    const zip = new Zip((err, chunk) => {
      if (err) throw err;
      chunks.push(chunk);
    });
    const bag = new BagZip(zip);
    const video = bag.payload('media/m1/a1.mp4');
    video.push(strToU8('part one, '), false);
    video.push(strToU8('part two'), true);
    bag.payloadBytesOf('manifest.json', strToU8('{"format":"lock-export/v3"}'));
    bag.finish('test archive', '2026-11-29');

    const files = unzipSync(concat(chunks));
    expect(strFromU8(files['bagit.txt'])).toBe('BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n');
    expect(strFromU8(files['data/media/m1/a1.mp4'])).toBe('part one, part two');
    const lines = strFromU8(files['manifest-sha256.txt']).trim().split('\n');
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const [sum, path] = line.split('  ');
      expect(hex(sha256(files[path]))).toBe(sum);
    }
    const size = files['data/media/m1/a1.mp4'].length + files['data/manifest.json'].length;
    expect(strFromU8(files['bag-info.txt'])).toContain(`Payload-Oxum: ${size}.2`);
    const tagLines = strFromU8(files['tagmanifest-sha256.txt']).trim().split('\n');
    expect(tagLines.map((l) => l.split('  ')[1])).toEqual(['bagit.txt', 'bag-info.txt', 'manifest-sha256.txt']);
    for (const line of tagLines) {
      const [sum, path] = line.split('  ');
      expect(hex(sha256(files[path]))).toBe(sum);
    }
  });

  test('the viewer escapes "<" so memory text cannot end its script', () => {
    const html = viewerWith(VIEWER_HTML, JSON.stringify({ title: 'a </script><img src=x onerror=alert(1)>' }));
    expect(html).not.toContain('__LOCK_MANIFEST__');
    expect(html).toContain('\\u003c/script>\\u003cimg');
    expect(html.match(/<\/script>/g)).toHaveLength(2); // only the page's own two script tags
  });

  test('the viewer and schema are byte-for-byte the backend copies', () => {
    const backend = join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'main', 'resources', 'export');
    expect(VIEWER_HTML).toBe(readFileSync(join(backend, 'viewer.html'), 'utf8'));
    expect(MANIFEST_SCHEMA).toBe(readFileSync(join(backend, 'manifest.schema.json'), 'utf8'));
  });
});

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
