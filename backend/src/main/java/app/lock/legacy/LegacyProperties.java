package app.lock.legacy;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Legacy contacts (roadmap 7.3, decisions §34). Access is released after {@code missedCheckIns}
 * intervals of {@code checkInInterval} without any sign-in, token refresh or check-in, followed by a
 * {@code waitingPeriod} the owner can cancel from any device.
 */
@ConfigurationProperties("lock.legacy")
public record LegacyProperties(Duration checkInInterval, int missedCheckIns, Duration waitingPeriod, int maxContacts) {

    public LegacyProperties {
        checkInInterval = checkInInterval == null ? Duration.ofDays(30) : checkInInterval;
        missedCheckIns = missedCheckIns <= 0 ? 3 : missedCheckIns;
        waitingPeriod = waitingPeriod == null ? Duration.ofDays(30) : waitingPeriod;
        maxContacts = maxContacts <= 0 ? 5 : maxContacts;
    }

    /** How long without any activity before the waiting period starts. */
    public Duration inactiveAfter() {
        return checkInInterval.multipliedBy(missedCheckIns);
    }
}
