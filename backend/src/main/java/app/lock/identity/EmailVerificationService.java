package app.lock.identity;

import app.lock.audit.AuditEventType;
import app.lock.audit.AuditService;
import app.lock.common.ApiException;
import app.lock.config.LockProperties;
import app.lock.outbox.OutboxPublisher;
import app.lock.security.RateLimiter;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Email verification (roadmap 9.1, decisions §36). Password reset, invitations and legacy contacts all
 * trust the address, so a new account must confirm it. Until then the account works, but it can't be
 * invited, named as a legacy contact, or sent a password reset.
 *
 * <p>Same token design as password reset: the emailed token is {@code HMAC-SHA256(key, token id)} with
 * its own key label, rebuilt by the mail worker, so it's never stored, only its SHA-256. A link works
 * once, for {@code lock.verification.ttl}, only while it's the newest one, and only for the address it
 * was sent to.
 */
@Service
public class EmailVerificationService {

    static final String VERIFICATION_REQUESTED = "email.verification.requested";
    static final int MAX_RESENDS_PER_HOUR = 3;

    private final JdbcTemplate jdbc;
    private final UserRepository users;
    private final RateLimiter limiter;
    private final AuditService audit;
    private final OutboxPublisher outbox;
    private final VerificationProperties props;
    private final Clock clock;
    private final byte[] hmacKey;

    public EmailVerificationService(JdbcTemplate jdbc, UserRepository users, RateLimiter limiter, AuditService audit,
                                    OutboxPublisher outbox, VerificationProperties props, LockProperties lock, Clock clock) {
        this.jdbc = jdbc;
        this.users = users;
        this.limiter = limiter;
        this.audit = audit;
        this.outbox = outbox;
        this.props = props;
        this.clock = clock;
        // Derived from the JWT secret with its own label, so it never shares a key with other uses.
        this.hmacKey = hmac(Base64.getDecoder().decode(lock.jwt().secret()), "lock:email-verification-key:v1");
    }

    /** Every new account gets a link, in the same transaction that creates it. */
    @EventListener
    public void onUserCreated(UserCreatedEvent event) {
        users.findById(event.userId()).ifPresent(this::send);
    }

    /** "I didn't get it": a fresh link, a few times an hour at most. */
    @Transactional
    public void resend(UUID userId) {
        User user = users.findById(userId).filter(u -> u.getStatus() == User.Status.ACTIVE)
                .orElseThrow(() -> ApiException.notFound("User"));
        if (user.isEmailVerified()) {
            throw ApiException.conflict("ALREADY_VERIFIED", "Your email address is already confirmed");
        }
        Duration wait = limiter.tryAcquire("verify-resend:" + userId, MAX_RESENDS_PER_HOUR, Duration.ofHours(1));
        if (!wait.isZero()) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED",
                    "We've sent a few links already. Check your spam folder, or try again in an hour.");
        }
        send(user);
    }

    /** Uses a link. Valid only once, before it expires, while newest, and for the address it was sent to. */
    @Transactional
    public void confirm(String rawToken) {
        Instant now = Instant.now(clock);
        record Row(UUID id, UUID userId, String email) {}
        List<Row> rows = jdbc.query("""
                        SELECT id, user_id, email FROM email_verification_tokens
                        WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? FOR UPDATE""",
                (rs, i) -> new Row(rs.getObject("id", UUID.class), rs.getObject("user_id", UUID.class), rs.getString("email")),
                RefreshTokenService.hash(rawToken == null ? "" : rawToken), Timestamp.from(now));
        if (rows.isEmpty()) {
            throw invalid();
        }
        Row row = rows.getFirst();
        User user = users.findById(row.userId())
                .filter(u -> u.getStatus() == User.Status.ACTIVE && u.getEmail().equalsIgnoreCase(row.email()))
                .orElseThrow(EmailVerificationService::invalid);
        jdbc.update("UPDATE email_verification_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
                Timestamp.from(now), user.getId());
        if (!user.isEmailVerified()) {
            user.markEmailVerified(now);
            audit.record(AuditEventType.EMAIL_VERIFIED, user.getId(), null, null);
        }
    }

    /** Rebuilds the token for the mail worker, if it can still be used. */
    @Transactional(readOnly = true)
    public Optional<String> usableToken(UUID tokenId) {
        Boolean usable = jdbc.queryForObject("""
                        SELECT EXISTS (SELECT 1 FROM email_verification_tokens
                                       WHERE id = ? AND used_at IS NULL AND expires_at > ?)""",
                Boolean.class, tokenId, Timestamp.from(Instant.now(clock)));
        return Boolean.TRUE.equals(usable) ? Optional.of(rawToken(tokenId)) : Optional.empty();
    }

    /** Old links, kept a day past expiry for support questions, then removed. */
    @Transactional
    public int deleteExpired() {
        return jdbc.update("DELETE FROM email_verification_tokens WHERE expires_at < ?",
                Timestamp.from(Instant.now(clock).minus(Duration.ofDays(1))));
    }

    Duration ttl() {
        return props.ttl();
    }

    String url() {
        return props.url();
    }

    private void send(User user) {
        users.flush(); // a brand-new user is still only in the JPA context; the token row references it
        Instant now = Instant.now(clock);
        // Only the newest link works.
        jdbc.update("UPDATE email_verification_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
                Timestamp.from(now), user.getId());
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO email_verification_tokens (id, user_id, email, token_hash, created_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?)""",
                id, user.getId(), user.getEmail(), RefreshTokenService.hash(rawToken(id)), Timestamp.from(now),
                Timestamp.from(now.plus(props.ttl())));
        audit.record(AuditEventType.EMAIL_VERIFICATION_SENT, user.getId(), null, null);
        outbox.publish("user", user.getId(), VERIFICATION_REQUESTED, Map.of("tokenId", id.toString()));
    }

    String rawToken(UUID id) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(hmac(hmacKey, id.toString()));
    }

    private static byte[] hmac(byte[] key, String message) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static ApiException invalid() {
        return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_VERIFICATION_TOKEN",
                "This link is invalid or has expired. Sign in and ask for a new one.");
    }
}
