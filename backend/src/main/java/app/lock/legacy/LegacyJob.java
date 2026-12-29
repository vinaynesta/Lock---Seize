package app.lock.legacy;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Legacy contacts (roadmap 7.3). Activity is checked first, so an owner who came back is never released
 * in the same run. Rows are claimed with SKIP LOCKED, so several instances can run this at once.
 */
@Component
class LegacyJob {

    private static final Logger log = LoggerFactory.getLogger(LegacyJob.class);
    private static final int BATCH = 100;

    private final LegacyService legacy;

    LegacyJob(LegacyService legacy) {
        this.legacy = legacy;
    }

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT5M")
    void run() {
        int cancelled = legacy.cancelWaitsAfterActivity(BATCH);
        int started = legacy.startDueWaits(BATCH);
        int released = legacy.releaseDue(BATCH);
        if (cancelled + started + released > 0) {
            log.info("Legacy contacts: {} waiting periods cancelled, {} started, {} released", cancelled, started, released);
        }
    }
}
