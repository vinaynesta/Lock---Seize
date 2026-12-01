package app.lock.timestamp;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.HexFormat;
import org.junit.jupiter.api.Test;

/**
 * Roadmap 6.2: the .ots files are in the reference format. Writes target/ots-sample.ots, which the
 * reference client parses (`ots info target/ots-sample.ots`), and round-trips it through the parser.
 */
class OpenTimestampsTest {

    @Test
    void writesAProofTheReferenceFormatCanRead() throws Exception {
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        String calendar = "https://alice.btc.calendar.opentimestamps.org";
        s.createContext("/digest", ex -> {
            ex.getRequestBody().readAllBytes();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            out.write(0xf0);
            out.write(4);
            out.writeBytes(new byte[] {1, 2, 3, 4});
            out.write(0x08);
            out.write(0x00);
            out.writeBytes(HexFormat.of().parseHex("83dfe30d2ef90c8e"));
            byte[] uri = calendar.getBytes(StandardCharsets.UTF_8);
            out.write(uri.length + 1);
            out.write(uri.length);
            out.writeBytes(uri);
            byte[] body = out.toByteArray();
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });
        s.start();
        try {
            OpenTimestamps ots = new OpenTimestamps(HttpClient.newHttpClient(), Duration.ofSeconds(5));
            byte[] digest = OpenTimestamps.sha256("lock".getBytes(StandardCharsets.UTF_8));
            byte[] proof = ots.stamp("http://127.0.0.1:" + s.getAddress().getPort(), digest);
            Files.write(Path.of("target", "ots-sample.ots"), proof);
            // Round trip: parse → serialize gives the same bytes.
            OpenTimestamps.Reader r = new OpenTimestamps.Reader(proof);
            r.bytes(OpenTimestamps.MAGIC.length + 2);
            r.bytes(32);
            OpenTimestamps.Node node = OpenTimestamps.Node.parse(r);
            ByteArrayOutputStream again = new ByteArrayOutputStream();
            node.write(again);
            assertThat(again.toByteArray()).isEqualTo(java.util.Arrays.copyOfRange(proof, OpenTimestamps.MAGIC.length + 34, proof.length));
            assertThat(OpenTimestamps.complete(proof)).isFalse();
        } finally {
            s.stop(0);
        }
    }

    /** The RFC 3161 request is valid DER: target/tsa-sample.tsq parses with `openssl ts -query -in … -text`. */
    @Test
    void writesAnRfc3161RequestOpensslCanRead() throws Exception {
        byte[] digest = OpenTimestamps.sha256("lock".getBytes(StandardCharsets.UTF_8));
        byte[] req = Rfc3161.request(digest, new byte[] {0x12, 0x34, 0x56, 0x78, 0x1a, 0x2b, 0x3c, 0x4d});
        Files.write(Path.of("target", "tsa-sample.tsq"), req);
        assertThat(req[0]).isEqualTo((byte) 0x30);
        assertThat(req.length).isEqualTo(69);
    }
}
