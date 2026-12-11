package app.lock.identity;

import app.lock.email.EmailSender;
import app.lock.outbox.OutboxEvent;
import app.lock.outbox.OutboxEventHandler;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Sends the "confirm your email" link (roadmap 9.1). Nothing is sent if the address was confirmed, or
 * the link superseded, before the event is handled. Also removes old links every 6 hours.
 */
@Component
class EmailVerificationMailer implements OutboxEventHandler {

    private final EmailVerificationService verification;
    private final UserRepository users;
    private final EmailSender email;

    EmailVerificationMailer(EmailVerificationService verification, UserRepository users, EmailSender email) {
        this.verification = verification;
        this.users = users;
        this.email = email;
    }

    @Override
    public boolean supports(String eventType) {
        return eventType.equals(EmailVerificationService.VERIFICATION_REQUESTED);
    }

    @Override
    public void handle(OutboxEvent event) {
        User user = users.findById(event.getAggregateId())
                .filter(u -> u.getStatus() == User.Status.ACTIVE && !u.isEmailVerified())
                .orElse(null);
        if (user == null) {
            return;
        }
        UUID tokenId = UUID.fromString((String) event.getPayload().get("tokenId"));
        verification.usableToken(tokenId).ifPresent(token -> email.send(user.getEmail(), "Confirm your email for Lock", """
                Hi %s,

                Welcome to Lock. Please confirm this is your email address:

                %s

                The link works once and expires in %d hours. Until you confirm, people can't invite you
                to a shared vault or name you as a legacy contact, and we can't send you a password reset.

                If you didn't create a Lock account, ignore this email.
                """.formatted(user.getDisplayName(), link(token), verification.ttl().toHours())));
    }

    @Scheduled(fixedDelayString = "PT6H", initialDelayString = "PT7M")
    void deleteExpired() {
        verification.deleteExpired();
    }

    private String link(String token) {
        String base = verification.url();
        return base + (base.contains("?") ? "&" : "?") + "token=" + URLEncoder.encode(token, StandardCharsets.UTF_8);
    }
}
