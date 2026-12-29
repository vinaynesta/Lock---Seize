package app.lock.memory;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MemoryAudienceRepository extends JpaRepository<MemoryAudienceEntry, MemoryAudienceEntry.Id> {

    List<MemoryAudienceEntry> findByIdMemoryId(UUID memoryId);

    boolean existsByIdMemoryIdAndIdUserId(UUID memoryId, UUID userId);
}
