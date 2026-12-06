package app.lock.timestamp;

import java.net.http.HttpClient;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Independent timestamps for locked memories (roadmap 6.2). {@link #schedule} records one row per
 * provider when a memory locks (idempotent); {@link #work} requests the stamps and upgrades
 * OpenTimestamps proofs once Bitcoin has confirmed them. Network calls happen outside any open
 * transaction; each row is then updated on its own, so one slow provider doesn't hold the others.
 */
@Service
public class TimestampService {

    private static final Logger log = LoggerFactory.getLogger(TimestampService.class);
    static final int MAX_ATTEMPTS = 8;

    public record Proof(UUID id, String kind, String provider, String status, Instant createdAt, Instant updatedAt) {}

    private final JdbcTemplate jdbc;
    private final TimestampProperties props;
    private final Clock clock;
    private final OpenTimestamps ots;
    private final Rfc3161 tsa;

    TimestampService(JdbcTemplate jdbc, TimestampProperties props, Clock clock) {
        this.jdbc = jdbc;
        this.props = props;
        this.clock = clock;
        HttpClient http = HttpClient.newBuilder().connectTimeout(props.timeout()).followRedirects(HttpClient.Redirect.NORMAL).build();
        this.ots = new OpenTimestamps(http, props.timeout());
        this.tsa = new Rfc3161(http, props.timeout());
    }

    /** One row per configured provider for this memory's content hash; repeated calls add nothing. */
    @Transactional
    public void schedule(UUID memoryId, String contentHashHex) {
        if (!props.enabled() || contentHashHex == null) {
            return;
        }
        byte[] digest = HexFormat.of().parseHex(contentHashHex);
        Timestamp now = Timestamp.from(Instant.now(clock));
        for (String calendar : props.otsCalendars()) {
            insert(memoryId, "OTS", calendar, digest, now);
        }
        for (String url : props.tsaUrls()) {
            insert(memoryId, "RFC3161", url, digest, now);
        }
    }

    private void insert(UUID memoryId, String kind, String provider, byte[] digest, Timestamp now) {
        jdbc.update("""
                INSERT INTO memory_timestamps (id, memory_id, kind, provider, digest, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?) ON CONFLICT (memory_id, provider) DO NOTHING""",
                UUID.randomUUID(), memoryId, kind, provider, digest, now, now);
    }

    private record Work(UUID id, String kind, String provider, byte[] digest, String status, byte[] proof, int attempts) {}

    /**
     * Requests pending stamps and upgrades OpenTimestamps proofs that have waited long enough. Rows are
     * claimed first ({@code FOR UPDATE SKIP LOCKED}, then {@code claimed_until}), so instances running the
     * job at once never call a provider twice for the same row.
     */
    public int work(int batch) {
        Instant now = Instant.now(clock);
        List<Work> todo = jdbc.query("""
                UPDATE memory_timestamps SET claimed_until = ?
                WHERE id IN (
                    SELECT id FROM memory_timestamps
                    WHERE ((status = 'PENDING') OR (status = 'STAMPED' AND updated_at < ?))
                      AND (claimed_until IS NULL OR claimed_until < ?)
                    ORDER BY updated_at LIMIT ? FOR UPDATE SKIP LOCKED)
                RETURNING id, kind, provider, digest, status, proof, attempts""",
                (rs, i) -> new Work(rs.getObject("id", UUID.class), rs.getString("kind"), rs.getString("provider"),
                        rs.getBytes("digest"), rs.getString("status"), rs.getBytes("proof"), rs.getInt("attempts")),
                Timestamp.from(now.plus(props.timeout().multipliedBy(4))), Timestamp.from(now.minus(props.upgradeAfter())),
                Timestamp.from(now), batch);
        int done = 0;
        for (Work w : todo) {
            try {
                if (w.status().equals("PENDING")) {
                    byte[] proof = w.kind().equals("OTS") ? ots.stamp(w.provider(), w.digest()) : tsa.stamp(w.provider(), w.digest());
                    String status = w.kind().equals("OTS") && !OpenTimestamps.complete(proof) ? "STAMPED" : "COMPLETE";
                    update(w.id(), status, proof, w.attempts() + 1, null);
                } else {
                    byte[] upgraded = ots.upgrade(w.proof());
                    if (upgraded != null) {
                        update(w.id(), OpenTimestamps.complete(upgraded) ? "COMPLETE" : "STAMPED", upgraded, w.attempts(), null);
                    } else {
                        touch(w.id()); // not confirmed yet: look again after upgradeAfter
                    }
                }
                done++;
            } catch (Exception e) {
                int attempts = w.attempts() + 1;
                boolean pending = w.status().equals("PENDING");
                // A stamp that keeps failing gives up; a received proof is kept (still upgradable by the user).
                update(w.id(), pending && attempts >= MAX_ATTEMPTS ? "FAILED" : w.status(), w.proof(), attempts, e.getMessage());
                log.warn("Timestamp {} with {} failed: {}", w.kind(), w.provider(), e.getMessage());
            }
        }
        return done;
    }

    private void update(UUID id, String status, byte[] proof, int attempts, String error) {
        jdbc.update("UPDATE memory_timestamps SET status = ?, proof = ?, attempts = ?, last_error = ?, updated_at = ?, claimed_until = NULL WHERE id = ?",
                status, proof, attempts, error == null ? null : error.substring(0, Math.min(error.length(), 500)),
                Timestamp.from(Instant.now(clock)), id);
    }

    private void touch(UUID id) {
        jdbc.update("UPDATE memory_timestamps SET updated_at = ?, claimed_until = NULL WHERE id = ?", Timestamp.from(Instant.now(clock)), id);
    }

    @Transactional(readOnly = true)
    public List<Proof> list(UUID memoryId) {
        return jdbc.query("SELECT id, kind, provider, status, created_at, updated_at FROM memory_timestamps WHERE memory_id = ? ORDER BY kind, provider",
                (rs, i) -> new Proof(rs.getObject("id", UUID.class), rs.getString("kind"), rs.getString("provider"),
                        rs.getString("status"), rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("updated_at").toInstant()),
                memoryId);
    }

    /** The proof file, or null if none yet. */
    @Transactional(readOnly = true)
    public Map<String, Object> proof(UUID memoryId, UUID timestampId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT kind, proof FROM memory_timestamps WHERE memory_id = ? AND id = ? AND proof IS NOT NULL", memoryId, timestampId);
        return rows.isEmpty() ? null : rows.get(0);
    }
}
