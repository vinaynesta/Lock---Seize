package app.lock.timestamp;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

/**
 * Minimal OpenTimestamps client (roadmap 6.2): builds detached {@code .ots} proofs in the standard format
 * that the reference {@code ots} tool reads, and upgrades them once the calendar has a Bitcoin attestation.
 *
 * <p>Format (python-opentimestamps): magic, version 1, file-hash op SHA256, the 32-byte digest, then the
 * timestamp tree. A tree node is a list of items, each but the last preceded by {@code 0xff}; an item is
 * an attestation ({@code 0x00}, 8-byte tag, varbytes payload) or an operation (tag, varbytes argument for
 * append/prepend) followed by its child node. Like the reference client, a random 16-byte nonce is
 * appended and hashed before submission, so the calendar never sees the content hash itself.
 */
final class OpenTimestamps {

    static final byte[] MAGIC = {0x00, 'O', 'p', 'e', 'n', 'T', 'i', 'm', 'e', 's', 't', 'a', 'm', 'p', 's', 0x00, 0x00,
            'P', 'r', 'o', 'o', 'f', 0x00, (byte) 0xbf, (byte) 0x89, (byte) 0xe2, (byte) 0xe8, (byte) 0x84, (byte) 0xe8,
            (byte) 0x92, (byte) 0x94};
    static final byte OP_SHA256 = 0x08;
    static final byte OP_APPEND = (byte) 0xf0;
    static final byte OP_PREPEND = (byte) 0xf1;
    static final HexFormat HEX = HexFormat.of();
    static final byte[] PENDING_TAG = HEX.parseHex("83dfe30d2ef90c8e");
    static final byte[] BITCOIN_TAG = HEX.parseHex("0588960d73d71901");

    private static final SecureRandom RANDOM = new SecureRandom();
    private final HttpClient http;
    private final Duration timeout;

    OpenTimestamps(HttpClient http, Duration timeout) {
        this.http = http;
        this.timeout = timeout;
    }

    /** Submits the digest (nonce-hashed) to one calendar; returns a complete {@code .ots} file (pending until upgraded). */
    byte[] stamp(String calendar, byte[] digest) throws Exception {
        byte[] nonce = new byte[16];
        RANDOM.nextBytes(nonce);
        byte[] commitment = sha256(concat(digest, nonce));
        HttpResponse<byte[]> res = http.send(HttpRequest.newBuilder(URI.create(strip(calendar) + "/digest"))
                .timeout(timeout).header("Accept", "application/vnd.opentimestamps.v1")
                .POST(HttpRequest.BodyPublishers.ofByteArray(commitment)).build(), HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() != 200) {
            throw new IllegalStateException("calendar answered " + res.statusCode());
        }
        Node calendarNode = Node.parse(new Reader(res.body()));
        Node root = new Node();
        Node afterNonce = new Node();
        root.items.add(new Op(OP_APPEND, nonce, afterNonce));
        afterNonce.items.add(new Op(OP_SHA256, null, calendarNode));
        return file(digest, root);
    }

    /**
     * Asks each pending attestation's calendar for the upgraded timestamp. Returns the new file, or null if
     * nothing changed yet. Pending attestations behind an operation this client can't compute stay as they
     * are; the reference tool can still upgrade them.
     */
    byte[] upgrade(byte[] ots) throws Exception {
        Reader r = new Reader(ots);
        byte[] magic = r.bytes(MAGIC.length);
        if (!java.util.Arrays.equals(magic, MAGIC) || r.varuint() != 1 || r.u8() != (OP_SHA256 & 0xff)) {
            throw new IllegalArgumentException("not a SHA-256 OpenTimestamps file");
        }
        byte[] digest = r.bytes(32);
        Node root = Node.parse(r);
        boolean changed = upgradeNode(root, digest);
        return changed ? file(digest, root) : null;
    }

    private boolean upgradeNode(Node node, byte[] msg) throws Exception {
        boolean changed = false;
        List<Object> next = new ArrayList<>();
        for (Object item : node.items) {
            if (item instanceof Attestation a && java.util.Arrays.equals(a.tag, PENDING_TAG)) {
                String calendar = new String(new Reader(a.payload).varbytes(), StandardCharsets.UTF_8);
                HttpResponse<byte[]> res = http.send(HttpRequest.newBuilder(
                                URI.create(strip(calendar) + "/timestamp/" + HEX.formatHex(msg)))
                        .timeout(timeout).header("Accept", "application/vnd.opentimestamps.v1").GET().build(),
                        HttpResponse.BodyHandlers.ofByteArray());
                if (res.statusCode() == 200) {
                    next.addAll(Node.parse(new Reader(res.body())).items); // replaces the pending attestation
                    changed = true;
                    continue;
                }
            } else if (item instanceof Op op) {
                byte[] out = op.apply(msg);
                if (out != null && upgradeNode(op.child, out)) {
                    changed = true;
                }
            }
            next.add(item);
        }
        node.items.clear();
        node.items.addAll(next);
        return changed;
    }

    /** True once any branch carries a Bitcoin block attestation. */
    static boolean complete(byte[] ots) {
        return indexOf(ots, BITCOIN_TAG) >= 0;
    }

    private static byte[] file(byte[] digest, Node root) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes(MAGIC);
        writeVaruint(out, 1);
        out.write(OP_SHA256);
        out.writeBytes(digest);
        root.write(out);
        return out.toByteArray();
    }

    // ---- Tree ----------------------------------------------------------------------------------------

    record Attestation(byte[] tag, byte[] payload) {}

    record Op(byte tag, byte[] arg, Node child) {
        byte[] apply(byte[] msg) {
            return switch (tag) {
                case OP_SHA256 -> sha256(msg);
                case OP_APPEND -> concat(msg, arg);
                case OP_PREPEND -> concat(arg, msg);
                default -> null; // an operation this client doesn't compute (e.g. RIPEMD-160)
            };
        }
    }

    static final class Node {
        final List<Object> items = new ArrayList<>();

        static Node parse(Reader r) {
            Node n = new Node();
            while (true) {
                int tag = r.u8();
                boolean more = tag == 0xff;
                if (more) {
                    tag = r.u8();
                }
                n.items.add(item(tag, r));
                if (!more) {
                    return n;
                }
            }
        }

        private static Object item(int tag, Reader r) {
            if (tag == 0x00) {
                return new Attestation(r.bytes(8), r.varbytes());
            }
            byte[] arg = (tag == (OP_APPEND & 0xff) || tag == (OP_PREPEND & 0xff)) ? r.varbytes() : null;
            return new Op((byte) tag, arg, parse(r));
        }

        void write(ByteArrayOutputStream out) {
            for (int i = 0; i < items.size(); i++) {
                if (i < items.size() - 1) {
                    out.write(0xff);
                }
                if (items.get(i) instanceof Attestation a) {
                    out.write(0x00);
                    out.writeBytes(a.tag);
                    writeVarbytes(out, a.payload);
                } else {
                    Op op = (Op) items.get(i);
                    out.write(op.tag);
                    if (op.arg != null) {
                        writeVarbytes(out, op.arg);
                    }
                    op.child.write(out);
                }
            }
        }
    }

    static final class Reader {
        private final byte[] buf;
        private int pos;

        Reader(byte[] buf) {
            this.buf = buf;
        }

        int u8() {
            if (pos >= buf.length) {
                throw new IllegalArgumentException("truncated OpenTimestamps data");
            }
            return buf[pos++] & 0xff;
        }

        byte[] bytes(int n) {
            if (n < 0 || pos + n > buf.length) {
                throw new IllegalArgumentException("truncated OpenTimestamps data");
            }
            byte[] out = java.util.Arrays.copyOfRange(buf, pos, pos + n);
            pos += n;
            return out;
        }

        long varuint() {
            long value = 0;
            int shift = 0;
            while (true) {
                int b = u8();
                value |= (long) (b & 0x7f) << shift;
                if ((b & 0x80) == 0) {
                    return value;
                }
                shift += 7;
                if (shift > 63) {
                    throw new IllegalArgumentException("varuint too long");
                }
            }
        }

        byte[] varbytes() {
            long n = varuint();
            if (n > 8192) {
                throw new IllegalArgumentException("varbytes too long");
            }
            return bytes((int) n);
        }
    }

    // ---- Helpers ---------------------------------------------------------------------------------------

    static void writeVaruint(ByteArrayOutputStream out, long value) {
        do {
            int b = (int) (value & 0x7f);
            value >>>= 7;
            out.write(value != 0 ? b | 0x80 : b);
        } while (value != 0);
    }

    static void writeVarbytes(ByteArrayOutputStream out, byte[] b) {
        writeVaruint(out, b.length);
        out.writeBytes(b);
    }

    static byte[] sha256(byte[] b) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(b);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static byte[] concat(byte[] a, byte[] b) {
        byte[] out = java.util.Arrays.copyOf(a, a.length + b.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
    }

    private static String strip(String url) {
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }

    private static int indexOf(byte[] hay, byte[] needle) {
        outer:
        for (int i = 0; i <= hay.length - needle.length; i++) {
            for (int j = 0; j < needle.length; j++) {
                if (hay[i + j] != needle[j]) {
                    continue outer;
                }
            }
            return i;
        }
        return -1;
    }
}
