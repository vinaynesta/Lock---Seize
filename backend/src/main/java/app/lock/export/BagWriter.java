package app.lock.export;

import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Writes a BagIt 1.0 bag (RFC 8493) into a ZIP (roadmap 6.3): payload files under {@code data/}, each
 * hashed with SHA-256 as it streams, then {@code bagit.txt}, {@code bag-info.txt} (with Payload-Oxum),
 * {@code manifest-sha256.txt} and {@code tagmanifest-sha256.txt}. Any BagIt tool (Library of Congress
 * Bagger, bagit-python) can validate the archive, and no Lock software is needed to read it.
 */
final class BagWriter {

    private final ZipOutputStream zip;
    private final Map<String, String> payload = new LinkedHashMap<>();
    private final Map<String, String> tags = new LinkedHashMap<>();
    private long payloadBytes;

    BagWriter(ZipOutputStream zip) {
        this.zip = zip;
    }

    /** Starts a payload file at {@code data/<path>}; close the returned stream to finish it. */
    OutputStream payload(String path) throws IOException {
        String bagPath = "data/" + path;
        zip.putNextEntry(new ZipEntry(bagPath));
        MessageDigest sha = sha256();
        return new FilterOutputStream(zip) {
            @Override
            public void write(int b) throws IOException {
                zip.write(b);
                sha.update((byte) b);
                payloadBytes++;
            }

            @Override
            public void write(byte[] b, int off, int len) throws IOException {
                zip.write(b, off, len);
                sha.update(b, off, len);
                payloadBytes += len;
            }

            @Override
            public void close() throws IOException {
                zip.closeEntry();
                payload.put(bagPath, HexFormat.of().formatHex(sha.digest()));
            }
        };
    }

    /** Writes the tag files. Call once, after the last payload file. */
    void finish(String description) throws IOException {
        tag("bagit.txt", "BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n");
        tag("bag-info.txt", "Source-Organization: Lock\n"
                + "Bagging-Date: " + LocalDate.now(java.time.ZoneOffset.UTC) + "\n"
                + "External-Description: " + description.replace('\n', ' ') + "\n"
                + "Payload-Oxum: " + payloadBytes + "." + payload.size() + "\n");
        StringBuilder manifest = new StringBuilder();
        payload.forEach((path, sum) -> manifest.append(sum).append("  ").append(path).append('\n'));
        tag("manifest-sha256.txt", manifest.toString());
        StringBuilder tagManifest = new StringBuilder();
        tags.forEach((path, sum) -> tagManifest.append(sum).append("  ").append(path).append('\n'));
        byte[] tm = tagManifest.toString().getBytes(StandardCharsets.UTF_8);
        zip.putNextEntry(new ZipEntry("tagmanifest-sha256.txt"));
        zip.write(tm);
        zip.closeEntry();
    }

    private void tag(String path, String content) throws IOException {
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        zip.putNextEntry(new ZipEntry(path));
        zip.write(bytes);
        zip.closeEntry();
        tags.put(path, HexFormat.of().formatHex(sha256().digest(bytes)));
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
