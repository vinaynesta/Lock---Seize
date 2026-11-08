package app.lock.timestamp;

import app.lock.outbox.OutboxEvent;
import app.lock.outbox.OutboxEventHandler;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** On {@code memory.locked}: schedules the independent timestamps of its content hash (roadmap 6.2). */
@Component
class TimestampHandler implements OutboxEventHandler {

    private final TimestampService timestamps;
    private final JdbcTemplate jdbc;

    TimestampHandler(TimestampService timestamps, JdbcTemplate jdbc) {
        this.timestamps = timestamps;
        this.jdbc = jdbc;
    }

    @Override
    public boolean supports(String eventType) {
        return eventType.equals("memory.locked");
    }

    @Override
    public void handle(OutboxEvent event) {
        UUID memoryId = event.getAggregateId();
        String hash = jdbc.query("SELECT content_hash FROM memories WHERE id = ?", rs -> rs.next() ? rs.getString(1) : null, memoryId);
        timestamps.schedule(memoryId, hash); // idempotent: redelivery adds nothing
    }
}
