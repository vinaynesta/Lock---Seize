package app.lock.identity;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Email verification (roadmap 9.1). {@code url} is the client page that takes {@code ?token=}; the
 * link works for {@code ttl}.
 */
@ConfigurationProperties("lock.verification")
public record VerificationProperties(String url, Duration ttl) {

    public VerificationProperties {
        url = url == null || url.isBlank() ? "http://localhost:8081/verify-email" : url;
        ttl = ttl == null ? Duration.ofHours(48) : ttl;
    }
}
