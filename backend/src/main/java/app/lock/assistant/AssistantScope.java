package app.lock.assistant;

import java.util.Arrays;

/** What an assistant token may do (roadmap 12.1, docs/mcp-integration.md §6). */
public enum AssistantScope {
    VAULTS_READ("lock.vaults.read"),
    MEMORIES_READ("lock.memories.read"),
    LOCATION_READ("lock.location.read"),
    MEDIA_READ("lock.media.read"),
    DRAFTS_WRITE("lock.drafts.write"),
    REFLECTIONS_WRITE("lock.reflections.write");

    private final String value;

    AssistantScope(String value) {
        this.value = value;
    }

    public String value() {
        return value;
    }

    public static AssistantScope of(String value) {
        return Arrays.stream(values()).filter(s -> s.value.equals(value)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Unknown scope " + value));
    }
}
