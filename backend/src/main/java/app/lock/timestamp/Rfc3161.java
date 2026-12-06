package app.lock.timestamp;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.SecureRandom;
import java.time.Duration;

/**
 * Minimal RFC 3161 client (roadmap 6.2). Sends a DER TimeStampReq for a SHA-256 digest (certReq true,
 * random nonce) and keeps the authority's TimeStampResp as returned: a {@code .tsr} that verifies with
 * {@code openssl ts -verify -digest <content hash> -in proof.tsr -CAfile <tsa ca>}. The server only checks
 * that the status is granted; signature validation is the verifier's job, against the TSA's chain.
 */
final class Rfc3161 {

    private static final byte[] SHA256_ALGORITHM = {0x30, 0x0d, 0x06, 0x09, 0x60, (byte) 0x86, 0x48, 0x01, 0x65, 0x03,
            0x04, 0x02, 0x01, 0x05, 0x00};
    private static final SecureRandom RANDOM = new SecureRandom();
    private final HttpClient http;
    private final Duration timeout;

    Rfc3161(HttpClient http, Duration timeout) {
        this.http = http;
        this.timeout = timeout;
    }

    static byte[] request(byte[] digest, byte[] nonce8) {
        ByteArrayOutputStream imprint = new ByteArrayOutputStream();
        imprint.writeBytes(SHA256_ALGORITHM);
        imprint.write(0x04);
        imprint.write(digest.length);
        imprint.writeBytes(digest);
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.writeBytes(new byte[] {0x02, 0x01, 0x01}); // version 1
        body.write(0x30);
        body.write(imprint.size());
        body.writeBytes(imprint.toByteArray());
        body.writeBytes(new byte[] {0x02, 0x08});       // nonce INTEGER (8 bytes, kept positive)
        body.writeBytes(nonce8);
        body.writeBytes(new byte[] {0x01, 0x01, (byte) 0xff}); // certReq TRUE
        ByteArrayOutputStream req = new ByteArrayOutputStream();
        req.write(0x30);
        req.write(body.size());
        req.writeBytes(body.toByteArray());
        return req.toByteArray();
    }

    byte[] stamp(String tsaUrl, byte[] digest) throws Exception {
        byte[] nonce = new byte[8];
        RANDOM.nextBytes(nonce);
        nonce[0] &= 0x7f;
        if (nonce[0] == 0) {
            nonce[0] = 1; // DER: no leading zero byte on a positive INTEGER
        }
        HttpResponse<byte[]> res = http.send(HttpRequest.newBuilder(URI.create(tsaUrl)).timeout(timeout)
                .header("Content-Type", "application/timestamp-query")
                .POST(HttpRequest.BodyPublishers.ofByteArray(request(digest, nonce))).build(), HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() != 200) {
            throw new IllegalStateException("time-stamp authority answered " + res.statusCode());
        }
        int status = grantedStatus(res.body());
        if (status != 0 && status != 1) {
            throw new IllegalStateException("time-stamp authority refused (PKIStatus " + status + ")");
        }
        return res.body();
    }

    /** PKIStatus of a TimeStampResp, requiring a token after the status info. */
    static int grantedStatus(byte[] der) {
        int[] pos = {0};
        expect(der, pos, 0x30);
        int end = length(der, pos) + pos[0];
        expect(der, pos, 0x30);
        int infoEnd = length(der, pos) + pos[0];
        expect(der, pos, 0x02);
        int n = length(der, pos);
        int status = 0;
        for (int i = 0; i < n; i++) {
            status = (status << 8) | (der[pos[0]++] & 0xff);
        }
        if (infoEnd >= end) {
            throw new IllegalStateException("time-stamp response has no token");
        }
        return status;
    }

    private static void expect(byte[] der, int[] pos, int tag) {
        if (pos[0] >= der.length || (der[pos[0]++] & 0xff) != tag) {
            throw new IllegalStateException("not a TimeStampResp");
        }
    }

    private static int length(byte[] der, int[] pos) {
        int b = der[pos[0]++] & 0xff;
        if (b < 0x80) {
            return b;
        }
        int len = 0;
        for (int i = 0; i < (b & 0x7f); i++) {
            len = (len << 8) | (der[pos[0]++] & 0xff);
        }
        return len;
    }
}
