package app.lock.timestamp;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Independent timestamps for the proof of preservation (roadmap 6.2). Off by default: when enabled,
 * every memory's content hash is stamped at lock with each OpenTimestamps calendar and each RFC 3161
 * time-stamp authority listed. Only the 32-byte hash leaves the server.
 */
@ConfigurationProperties("lock.timestamp")
public record TimestampProperties(boolean enabled, List<String> otsCalendars, List<String> tsaUrls, Duration timeout,
                                  Duration upgradeAfter) {

    public TimestampProperties {
        otsCalendars = otsCalendars == null ? List.of() : List.copyOf(otsCalendars);
        tsaUrls = tsaUrls == null ? List.of() : List.copyOf(tsaUrls);
        timeout = timeout == null ? Duration.ofSeconds(20) : timeout;
        upgradeAfter = upgradeAfter == null ? Duration.ofHours(3) : upgradeAfter;
    }
}
