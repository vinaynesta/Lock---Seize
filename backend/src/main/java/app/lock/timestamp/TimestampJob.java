package app.lock.timestamp;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Requests pending stamps and upgrades OpenTimestamps proofs (roadmap 6.2). Instances share rows via SKIP LOCKED claims. */
@Component
class TimestampJob {

    private final TimestampService timestamps;
    private final TimestampProperties props;

    TimestampJob(TimestampService timestamps, TimestampProperties props) {
        this.timestamps = timestamps;
        this.props = props;
    }

    @Scheduled(fixedDelayString = "PT10M", initialDelayString = "PT2M")
    public void run() {
        if (props.enabled()) {
            timestamps.work(100);
        }
    }
}
