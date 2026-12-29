package app.lock.assistant;

import app.lock.audit.AuditEventType;
import app.lock.audit.AuditService;
import app.lock.common.ApiException;
import app.lock.identity.IdentityService;
import app.lock.identity.MfaService;
import app.lock.vault.VaultAccess;
import app.lock.vault.VaultService;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.EnumSet;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Assistant tokens (roadmap 12.1, decisions §35). A member creates one for an AI assistant (an MCP
 * client), choosing scopes and the vaults it may read. The raw token is shown once; only its SHA-256 is
 * stored, like refresh tokens. Sealed vaults can't be chosen: their content never reaches the server.
 */
@Service
public class AssistantTokenService {

    /** Every token starts with this, so it's recognisable in logs, leaks and secret scanners. */
    public static final String PREFIX = "lka_";
    static final int MAX_ACTIVE_TOKENS = 10;
    static final int DEFAULT_DAYS = 90;
    static final int MAX_DAYS = 365;

    public record TokenView(UUID id, String name, List<String> scopes, List<UUID> vaultIds, Instant createdAt,
                            Instant expiresAt, Instant lastUsedAt, Instant revokedAt) {}

    /** {@code token} is the only time the raw value exists outside the member's assistant. */
    public record CreatedToken(String token, TokenView details) {}

    private final JdbcTemplate jdbc;
    private final VaultService vaults;
    private final IdentityService identity;
    private final MfaService mfa;
    private final AuditService audit;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public AssistantTokenService(JdbcTemplate jdbc, VaultService vaults, IdentityService identity, MfaService mfa,
                                 AuditService audit, Clock clock) {
        this.jdbc = jdbc;
        this.vaults = vaults;
        this.identity = identity;
        this.mfa = mfa;
        this.audit = audit;
        this.clock = clock;
    }

    /** Creating a token hands out read access to memories, so it needs the password (and MFA if on). */
    @Transactional
    public CreatedToken create(UUID userId, String password, String mfaCode, String name, List<String> scopeValues,
                               List<UUID> vaultIds, Integer expiresInDays) {
        identity.verifyPassword(userId, password);
        mfa.require(userId, mfaCode);
        if (name == null || name.isBlank()) {
            throw ApiException.badRequest("INVALID_TOKEN", "Give the token a name, for example the assistant you'll use it with");
        }
        Set<AssistantScope> scopes = EnumSet.noneOf(AssistantScope.class);
        for (String v : scopeValues == null ? List.<String>of() : scopeValues) {
            try {
                scopes.add(AssistantScope.of(v));
            } catch (IllegalArgumentException e) {
                throw ApiException.badRequest("INVALID_SCOPE", "Unknown scope " + v);
            }
        }
        if (scopes.isEmpty()) {
            throw ApiException.badRequest("INVALID_SCOPE", "Choose at least one permission");
        }
        Set<UUID> chosen = new LinkedHashSet<>(vaultIds == null ? List.of() : vaultIds);
        if (chosen.isEmpty()) {
            throw ApiException.badRequest("INVALID_VAULTS", "Choose at least one vault");
        }
        for (UUID vault : chosen) {
            VaultAccess access = vaults.requireMember(vault, userId); // 404 for vaults that aren't yours
            if (access.isSealed()) {
                throw ApiException.badRequest("SEALED_VAULT",
                        "Sealed vaults can't be shared with an assistant: their content never leaves members' devices unencrypted");
            }
        }
        int days = expiresInDays == null ? DEFAULT_DAYS : expiresInDays;
        if (days < 1 || days > MAX_DAYS) {
            throw ApiException.badRequest("INVALID_TOKEN", "A token can last 1 to " + MAX_DAYS + " days");
        }
        Instant now = Instant.now(clock);
        Integer active = jdbc.queryForObject(
                "SELECT count(*) FROM assistant_tokens WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?",
                Integer.class, userId, Timestamp.from(now));
        if (active != null && active >= MAX_ACTIVE_TOKENS) {
            throw ApiException.conflict("TOO_MANY_TOKENS", "You can have up to " + MAX_ACTIVE_TOKENS + " assistant tokens. Revoke one first.");
        }

        byte[] secret = new byte[32];
        random.nextBytes(secret);
        String raw = PREFIX + Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        UUID id = UUID.randomUUID();
        String scopeList = scopes.stream().map(AssistantScope::value).collect(Collectors.joining(","));
        jdbc.update("""
                INSERT INTO assistant_tokens (id, user_id, name, token_hash, scopes, created_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)""",
                id, userId, name.trim(), hash(raw), scopeList, Timestamp.from(now), Timestamp.from(now.plus(Duration.ofDays(days))));
        for (UUID vault : chosen) {
            jdbc.update("INSERT INTO assistant_token_vaults (token_id, vault_id) VALUES (?, ?)", id, vault);
        }
        audit.record(AuditEventType.ASSISTANT_TOKEN_CREATED, userId, null, null,
                Map.of("token", id.toString(), "scopes", scopeList, "vaults", chosen.size(), "days", days));
        return new CreatedToken(raw, get(userId, id));
    }

    @Transactional(readOnly = true)
    public List<TokenView> list(UUID userId) {
        List<UUID> ids = jdbc.queryForList("SELECT id FROM assistant_tokens WHERE user_id = ? ORDER BY created_at DESC",
                UUID.class, userId);
        List<TokenView> out = new ArrayList<>();
        for (UUID id : ids) {
            out.add(get(userId, id));
        }
        return out;
    }

    @Transactional
    public void revoke(UUID userId, UUID tokenId) {
        int n = jdbc.update("UPDATE assistant_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
                Timestamp.from(Instant.now(clock)), tokenId, userId);
        if (n == 0) {
            get(userId, tokenId); // 404 when it isn't theirs; already revoked is fine
            return;
        }
        audit.record(AuditEventType.ASSISTANT_TOKEN_REVOKED, userId, null, null, Map.of("token", tokenId.toString()));
    }

    /**
     * The principal for a raw token, or null if it's unknown, revoked, expired, or its owner's account is
     * no longer active. Records when it was last used, at most once a minute.
     */
    @Transactional
    public AssistantPrincipal authenticate(String raw) {
        if (raw == null || !raw.startsWith(PREFIX) || raw.length() > 100) {
            return null;
        }
        Instant now = Instant.now(clock);
        record Row(UUID id, UUID userId, String scopes, Instant lastUsed) {}
        List<Row> rows = jdbc.query("""
                        SELECT t.id, t.user_id, t.scopes, t.last_used_at FROM assistant_tokens t
                        JOIN users u ON u.id = t.user_id AND u.status = 'ACTIVE'
                        WHERE t.token_hash = ? AND t.revoked_at IS NULL AND t.expires_at > ?""",
                (rs, i) -> new Row(rs.getObject("id", UUID.class), rs.getObject("user_id", UUID.class), rs.getString("scopes"),
                        rs.getTimestamp("last_used_at") == null ? null : rs.getTimestamp("last_used_at").toInstant()),
                hash(raw), Timestamp.from(now));
        if (rows.isEmpty()) {
            return null;
        }
        Row row = rows.getFirst();
        if (row.lastUsed() == null || row.lastUsed().isBefore(now.minus(Duration.ofMinutes(1)))) {
            jdbc.update("UPDATE assistant_tokens SET last_used_at = ? WHERE id = ?", Timestamp.from(now), row.id());
        }
        Set<AssistantScope> scopes = EnumSet.noneOf(AssistantScope.class);
        for (String v : row.scopes().split(",")) {
            scopes.add(AssistantScope.of(v));
        }
        Set<UUID> vaultIds = Set.copyOf(jdbc.queryForList(
                "SELECT vault_id FROM assistant_token_vaults WHERE token_id = ?", UUID.class, row.id()));
        return new AssistantPrincipal(row.userId(), row.id(), scopes, vaultIds);
    }

    private TokenView get(UUID userId, UUID tokenId) {
        List<TokenView> rows = jdbc.query("""
                        SELECT id, name, scopes, created_at, expires_at, last_used_at, revoked_at
                        FROM assistant_tokens WHERE id = ? AND user_id = ?""",
                (rs, i) -> new TokenView(rs.getObject("id", UUID.class), rs.getString("name"),
                        List.of(rs.getString("scopes").split(",")), List.of(),
                        rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("expires_at").toInstant(),
                        rs.getTimestamp("last_used_at") == null ? null : rs.getTimestamp("last_used_at").toInstant(),
                        rs.getTimestamp("revoked_at") == null ? null : rs.getTimestamp("revoked_at").toInstant()),
                tokenId, userId);
        if (rows.isEmpty()) {
            throw ApiException.notFound("Assistant token");
        }
        TokenView t = rows.getFirst();
        List<UUID> vaultIds = jdbc.queryForList(
                "SELECT vault_id FROM assistant_token_vaults WHERE token_id = ? ORDER BY vault_id", UUID.class, tokenId);
        return new TokenView(t.id(), t.name(), t.scopes(), vaultIds, t.createdAt(), t.expiresAt(), t.lastUsedAt(), t.revokedAt());
    }

    static String hash(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
