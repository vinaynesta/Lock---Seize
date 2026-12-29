package app.lock.memory;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;

/** One member a SELECTED-audience memory is shown to (roadmap 7.4). Once the memory leaves DRAFT, rows are only ever added. */
@Entity
@Table(name = "memory_audience")
public class MemoryAudienceEntry {

    @Embeddable
    public record Id(UUID memoryId, UUID userId) implements Serializable {}

    @EmbeddedId
    private Id id;

    @Column(nullable = false)
    private Instant addedAt;

    protected MemoryAudienceEntry() {}

    MemoryAudienceEntry(UUID memoryId, UUID userId, Instant now) {
        this.id = new Id(memoryId, userId);
        this.addedAt = now;
    }

    public UUID getMemoryId() { return id.memoryId(); }
    public UUID getUserId() { return id.userId(); }
    public Instant getAddedAt() { return addedAt; }
}
