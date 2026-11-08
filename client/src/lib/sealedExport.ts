/**
 * On-device export of a sealed vault (roadmap 3.6f, 6.3). The server can't build it (it has no key), so
 * the device pages through the timeline, decrypts everything and writes the same layout as the server
 * export: a BagIt bag (format lock-export/v3) with data/manifest.json, data/media/…, data/proofs/…
 * (independent timestamps of the ciphertext hash, 6.2), the schema and an offline data/index.html. The ZIP holds
 * plaintext: it is written to the cache, handed to the share sheet, and deleted afterwards (also when
 * the export fails part-way). Media is streamed chunk by chunk from download to ZIP, so a single file
 * larger than the device's free memory still exports.
 */
import { File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Zip, strToU8 } from 'fflate';

import { api } from '@/api/lock';
import type { Memory, Vault } from '@/api/types';

import { BagZip, viewerWith } from './bag';
import { MANIFEST_SCHEMA, VIEWER_HTML } from './exportAssets';
import { decryptReflection } from './sealedDecrypt';
import { extensionFor, streamSealedAsset } from './sealedFiles';

const FORMAT = 'lock-export/v3';

export interface ExportProgress {
  memories: number;
  files: number;
}

export async function exportSealedVault(vault: Vault, onProgress: (p: ExportProgress) => void): Promise<void> {
  const target = new File(Paths.cache, `lock-export-${vault.id}.zip`);
  if (target.exists) target.delete();
  target.create();
  const out = target.open(FileMode.WriteOnly);
  let failure: unknown = null;
  const zip = new Zip((err, chunk) => {
    if (err) failure = err;
    else out.writeBytesSync(chunk); // fflate calls back synchronously; keep chunks in order
  });
  const bag = new BagZip(zip);

  const manifest: unknown[] = [];
  let files = 0;
  try {
    let cursor: string | undefined;
    do {
      const page = await api.timeline(vault.id, { limit: 50, cursor });
      for (const summary of page.memories) {
        const m: Memory = await api.memory(summary.id);
        if (m.title === null && m.encrypted) throw new Error("This device doesn't have every key for this vault yet");
        const reflections =
          (m.state === 'LOCKED' || m.state === 'ARCHIVED') && !m.sealedCapsule
            ? (await api.reflections(m.id)).map((r) => decryptReflection(vault.id, m.id, r))
            : [];
        const exported = [];
        for (const a of m.assets) {
          if (a.uploadStatus !== 'VERIFIED' && a.uploadStatus !== 'ATTACHED') continue;
          const path = `media/${m.id}/${a.id}${extensionFor(a.mimeType)}`;
          const entry = bag.payload(path);
          await streamSealedAsset(vault.id, m.encrypted?.keyVersion ?? vault.keyVersion, m.id, a, (bytes, final) =>
            entry.push(bytes, final),
          );
          if (failure) throw failure;
          exported.push({ id: a.id, type: a.type, mimeType: a.mimeType, path });
          onProgress({ memories: manifest.length, files: ++files });
        }
        const proofs = [];
        if (m.state === 'LOCKED' || m.state === 'ARCHIVED') {
          for (const ts of await api.timestamps(m.id)) {
            if (ts.status !== 'STAMPED' && ts.status !== 'COMPLETE') continue;
            const path = `proofs/${m.id}/${ts.id}${ts.kind === 'OTS' ? '.ots' : '.tsr'}`;
            bag.payloadBytesOf(path, await api.timestampProof(m.id, ts.id));
            proofs.push({ id: ts.id, kind: ts.kind, status: ts.status, path });
          }
        }
        const { encrypted: _ciphertext, ...plain } = m; // the export is the readable copy
        manifest.push({ memory: plain, reflections, files: exported, proofs });
        onProgress({ memories: manifest.length, files });
      }
      cursor = page.nextCursor;
    } while (cursor);

    const manifestJson = JSON.stringify({ format: FORMAT, vaultId: vault.id, vaultName: vault.name,
      exportedAt: new Date().toISOString(), sealed: true, memories: manifest });
    bag.payloadBytesOf('manifest.json', strToU8(manifestJson));
    bag.payloadBytesOf('schema/manifest.schema.json', strToU8(MANIFEST_SCHEMA));
    bag.payloadBytesOf('index.html', strToU8(viewerWith(VIEWER_HTML, manifestJson)));
    bag.finish(`Lock sealed vault archive, format ${FORMAT}. Open data/index.html in any browser.`);
    if (failure) throw failure;
  } catch (e) {
    out.close();
    if (target.exists) target.delete(); // a partial export is still plaintext
    throw e;
  }
  out.close();
  try {
    await Sharing.shareAsync(target.uri, { mimeType: 'application/zip', dialogTitle: `Export of ${vault.name}` });
  } finally {
    if (target.exists) target.delete(); // plaintext: never left behind
  }
}
