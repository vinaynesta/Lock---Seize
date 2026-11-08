package app.lock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.lock.support.IntegrationTest;
import app.lock.timestamp.TimestampService;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Roadmap 6.2: a locked memory's content hash is stamped with an OpenTimestamps calendar and an RFC 3161
 * authority (both faked here on a local HTTP server, byte-accurate), and the OTS proof is upgraded once
 * "Bitcoin" confirms it. Only the hash leaves the server; finished proofs never change.
 */
class TimestampIntegrationTest extends IntegrationTest {

    static final HexFormat HEX = HexFormat.of();
    static final byte[] PREFIX = {(byte) 0xab, (byte) 0xcd};
    static final List<byte[]> calendarDigests = new ArrayList<>();
    static final List<String> upgradeRequests = new ArrayList<>();
    static final List<byte[]> tsaRequests = new ArrayList<>();
    static final HttpServer fake = start();

    static HttpServer start() {
        try {
            HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            s.createContext("/cal/digest", ex -> {
                byte[] commitment = ex.getRequestBody().readAllBytes();
                calendarDigests.add(commitment);
                // A calendar's answer: prepend PREFIX, sha256, then a pending attestation naming the calendar.
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                out.write(0xf1);
                out.write(PREFIX.length);
                out.writeBytes(PREFIX);
                out.write(0x08);
                out.write(0x00);
                out.writeBytes(HEX.parseHex("83dfe30d2ef90c8e"));
                byte[] uri = ("http://127.0.0.1:" + ex.getLocalAddress().getPort() + "/cal").getBytes(StandardCharsets.UTF_8);
                out.write(uri.length + 1);
                out.write(uri.length);
                out.writeBytes(uri);
                reply(ex, 200, out.toByteArray());
            });
            s.createContext("/cal/timestamp/", ex -> {
                upgradeRequests.add(ex.getRequestURI().getPath().substring("/cal/timestamp/".length()));
                // Confirmed: sha256 then a Bitcoin block attestation (height 900000).
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                out.write(0x08);
                out.write(0x00);
                out.writeBytes(HEX.parseHex("0588960d73d71901"));
                byte[] height = {(byte) 0xa0, (byte) 0xf7, 0x36}; // varuint 900000
                out.write(height.length);
                out.writeBytes(height);
                reply(ex, 200, out.toByteArray());
            });
            s.createContext("/tsa", ex -> {
                tsaRequests.add(ex.getRequestBody().readAllBytes());
                // TimeStampResp: status granted (0) + a token placeholder.
                reply(ex, 200, new byte[] {0x30, 0x09, 0x30, 0x03, 0x02, 0x01, 0x00, 0x30, 0x02, 0x05, 0x00});
            });
            s.start();
            return s;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static void reply(com.sun.net.httpserver.HttpExchange ex, int code, byte[] body) throws java.io.IOException {
        ex.sendResponseHeaders(code, body.length);
        ex.getResponseBody().write(body);
        ex.close();
    }

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        String base = "http://127.0.0.1:" + fake.getAddress().getPort();
        r.add("lock.timestamp.enabled", () -> "true");
        r.add("lock.timestamp.ots-calendars", () -> base + "/cal");
        r.add("lock.timestamp.tsa-urls", () -> base + "/tsa");
    }

    @AfterAll
    static void stop() {
        fake.stop(0);
    }

    @Autowired
    TimestampService timestamps;

    @Test
    void lockingStampsTheContentHash_andTheProofUpgradesOnceConfirmed() throws Exception {
        TestUser ivo = register("Ivo");
        String id = createMemory(ivo, personalVault(ivo), "First snow");
        lockNow(ivo, id);
        while (dispatcher.dispatchBatch() > 0) {
            // memory.locked → schedule the timestamps
        }
        String contentHash = jdbc.queryForObject("SELECT content_hash FROM memories WHERE id = ?::uuid", String.class, id);
        byte[] digest = HEX.parseHex(contentHash);

        timestamps.work(500); // the shared test database may hold other tests' locked memories too
        assertThat(statuses(id)).containsExactlyInAnyOrder("OTS:STAMPED", "RFC3161:COMPLETE");
        // RFC 3161: the request carries the content hash, and the reply is kept; done at once.
        assertThat(tsaRequests.stream().anyMatch(r -> indexOf(r, digest) > 0)).isTrue();
        // OpenTimestamps: the calendar got SHA-256(hash ‖ nonce), never the hash itself.
        assertThat(calendarDigests.stream().noneMatch(d -> Arrays.equals(d, digest))).isTrue();

        String list = mvc.perform(get("/memories/" + id + "/timestamps").with(ivo.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.kind=='RFC3161')].status").value(org.hamcrest.Matchers.contains("COMPLETE")))
                .andExpect(jsonPath("$[?(@.kind=='OTS')].status").value(org.hamcrest.Matchers.contains("STAMPED")))
                .andReturn().getResponse().getContentAsString();
        String otsId = com.jayway.jsonpath.JsonPath.<List<String>>read(list, "$[?(@.kind=='OTS')].id").get(0);
        byte[] ots = mvc.perform(get("/memories/" + id + "/timestamps/" + otsId + "/proof").with(ivo.auth()))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.endsWith(".ots\"")))
                .andReturn().getResponse().getContentAsByteArray();
        // Layout: magic(31) ‖ version 1 ‖ op sha256 ‖ digest ‖ append(16-byte nonce) ‖ sha256 ‖ calendar answer.
        assertThat(ots[31]).isEqualTo((byte) 1);
        assertThat(ots[32]).isEqualTo((byte) 0x08);
        assertThat(Arrays.copyOfRange(ots, 33, 65)).isEqualTo(digest);
        assertThat(new byte[] {ots[65], ots[66]}).isEqualTo(new byte[] {(byte) 0xf0, 16});
        byte[] nonce = Arrays.copyOfRange(ots, 67, 83);
        byte[] sent = sha256(concat(digest, nonce));
        assertThat(calendarDigests.stream().anyMatch(d -> Arrays.equals(d, sent))).isTrue();
        assertThat(ots[83]).isEqualTo((byte) 0x08);

        // Hours later the calendar is asked about the commitment its own operations lead to.
        clock.advance(Duration.ofHours(4));
        timestamps.work(500);
        assertThat(statuses(id)).containsExactlyInAnyOrder("OTS:COMPLETE", "RFC3161:COMPLETE");
        assertThat(upgradeRequests).contains(HEX.formatHex(sha256(concat(PREFIX, sent))));
        mvc.perform(get("/memories/" + id + "/timestamps").with(ivo.auth()))
                .andExpect(jsonPath("$[?(@.kind=='OTS')].status").value(org.hamcrest.Matchers.contains("COMPLETE")));
        assertThatThrownBy(() -> jdbc.update("UPDATE memory_timestamps SET proof = NULL WHERE memory_id = ?::uuid", id))
                .hasMessageContaining("LOCK_IMMUTABLE");

        // Same access as the memory: others get 404.
        TestUser out = register("Out");
        mvc.perform(get("/memories/" + id + "/timestamps").with(out.auth())).andExpect(status().isNotFound());
    }

    private List<String> statuses(String memoryId) {
        return jdbc.queryForList("SELECT kind || ':' || status FROM memory_timestamps WHERE memory_id = ?::uuid", String.class, memoryId);
    }

    static byte[] sha256(byte[] b) throws Exception {
        return MessageDigest.getInstance("SHA-256").digest(b);
    }

    static byte[] concat(byte[] a, byte[] b) {
        byte[] out = Arrays.copyOf(a, a.length + b.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
    }

    static int indexOf(byte[] hay, byte[] needle) {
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
