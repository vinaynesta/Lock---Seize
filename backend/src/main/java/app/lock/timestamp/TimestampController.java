package app.lock.timestamp;

import app.lock.common.ApiException;
import app.lock.common.CurrentUser;
import app.lock.memory.MemoryService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** A memory's independent timestamps and their proof files (roadmap 6.2). Same access as the memory itself. */
@RestController
public class TimestampController {

    private final TimestampService timestamps;
    private final MemoryService memories;

    public TimestampController(TimestampService timestamps, MemoryService memories) {
        this.timestamps = timestamps;
        this.memories = memories;
    }

    @GetMapping("/memories/{memoryId}/timestamps")
    public List<TimestampService.Proof> list(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID memoryId) {
        memories.get(memoryId, CurrentUser.id(jwt)); // 404 for non-members
        return timestamps.list(memoryId);
    }

    /** {@code .ots} (verify with the OpenTimestamps client) or {@code .tsr} (verify with {@code openssl ts}). */
    @GetMapping("/memories/{memoryId}/timestamps/{timestampId}/proof")
    public ResponseEntity<byte[]> proof(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID memoryId, @PathVariable UUID timestampId) {
        memories.get(memoryId, CurrentUser.id(jwt));
        Map<String, Object> row = timestamps.proof(memoryId, timestampId);
        if (row == null) {
            throw ApiException.notFound("Timestamp proof");
        }
        boolean ots = "OTS".equals(row.get("kind"));
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(ots ? "application/vnd.opentimestamps.v1" : "application/timestamp-reply"))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"lock-" + memoryId + (ots ? ".ots" : ".tsr") + "\"")
                .body((byte[]) row.get("proof"));
    }
}
