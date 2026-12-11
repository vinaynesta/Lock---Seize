package app.lock.legacy;

import app.lock.audit.AuditEventType;
import app.lock.audit.AuditService;
import app.lock.common.ApiException;
import app.lock.identity.IdentityService;
import app.lock.identity.User;
import app.lock.outbox.OutboxPublisher;
import app.lock.vault.VaultService;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Legacy contacts (roadmap 7.3, decisions §34): people who get read-only access to chosen server-side
 * vaults if the owner stops using Lock.
 *
 * <p>Activity is any sign-in or token refresh (a new refresh token row) or an explicit check-in, so an
 * owner who simply uses the app never has to think about it. After {@link LegacyProperties#inactiveAfter()}
 * without activity a waiting period starts and the owner is told; any activity during it cancels the
 * release. Only when it ends unchallenged are the contacts added to the chosen vaults as viewers.
 * Sealed vaults can't be chosen: the server can't give anyone their key.
 */
@Service
public class LegacyService {

    /** Latest activity: an explicit check-in, or the newest refresh token (every sign-in and refresh makes one). */
    private static final String LAST_ACTIVITY = """
            GREATEST(p.last_check_in_at,
                     COALESCE((SELECT max(r.created_at) FROM refresh_tokens r WHERE r.user_id = p.owner_id), p.last_check_in_at))""";

    public enum State { ACTIVE, WAITING, RELEASED }

    public record ContactView(UUID id, UUID userId, String displayName, List<UUID> vaultIds, Instant createdAt) {}

    /** Someone who named the caller as a legacy contact, and where their plan stands. */
    public record NamedByView(UUID ownerId, String displayName, State state, Instant releasedAt) {}

    public record PlanView(State state, Instant lastActivityAt, Instant waitingStartsAt, Instant waitingUntil,
                           Instant releasedAt, int maxContacts, Duration checkInInterval, int missedCheckIns,
                           Duration waitingPeriod, List<ContactView> contacts, List<NamedByView> namedBy) {}

    private final JdbcTemplate jdbc;
    private final IdentityService identity;
    private final VaultService vaults;
    private final AuditService audit;
    private final OutboxPublisher outbox;
    private final LegacyProperties props;
    private final Clock clock;

    public LegacyService(JdbcTemplate jdbc, IdentityService identity, VaultService vaults, AuditService audit,
                         OutboxPublisher outbox, LegacyProperties props, Clock clock) {
        this.jdbc = jdbc;
        this.identity = identity;
        this.vaults = vaults;
        this.audit = audit;
        this.outbox = outbox;
        this.props = props;
        this.clock = clock;
    }

    // ---- Owner ----------------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public PlanView plan(UUID ownerId) {
        Instant now = Instant.now(clock);
        record Row(State state, Instant lastActivity, Instant waitingUntil, Instant releasedAt) {}
        List<Row> rows = jdbc.query("SELECT p.state, " + LAST_ACTIVITY + " AS last_activity, p.waiting_until, p.released_at "
                        + "FROM legacy_plans p WHERE p.owner_id = ?",
                (rs, i) -> new Row(State.valueOf(rs.getString("state")), instant(rs.getTimestamp("last_activity")),
                        instant(rs.getTimestamp("waiting_until")), instant(rs.getTimestamp("released_at"))),
                ownerId);
        Row row = rows.isEmpty() ? new Row(State.ACTIVE, now, null, null) : rows.getFirst();
        List<ContactView> contacts = contacts(ownerId);
        Instant startsAt = contacts.isEmpty() || row.state() != State.ACTIVE ? null : row.lastActivity().plus(props.inactiveAfter());
        return new PlanView(row.state(), row.lastActivity(), startsAt, row.waitingUntil(), row.releasedAt(), props.maxContacts(),
                props.checkInInterval(), props.missedCheckIns(), props.waitingPeriod(), contacts, namedBy(ownerId));
    }

    @Transactional
    public ContactView addContact(UUID ownerId, String email, List<UUID> vaultIds) {
        User contact = identity.getByEmail(email);
        if (!contact.isEmailVerified()) {
            throw ApiException.conflict("EMAIL_NOT_VERIFIED",
                    "This person needs to confirm their email address before you can name them");
        }
        if (contact.getId().equals(ownerId)) {
            throw ApiException.badRequest("INVALID_CONTACT", "You can't be your own legacy contact");
        }
        Integer count = jdbc.queryForObject("SELECT count(*) FROM legacy_contacts WHERE owner_id = ?", Integer.class, ownerId);
        if (count != null && count >= props.maxContacts()) {
            throw ApiException.conflict("TOO_MANY_CONTACTS", "You can name up to " + props.maxContacts() + " legacy contacts");
        }
        Boolean exists = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM legacy_contacts WHERE owner_id = ? AND contact_id = ?)",
                Boolean.class, ownerId, contact.getId());
        if (Boolean.TRUE.equals(exists)) {
            throw ApiException.conflict("ALREADY_CONTACT", "This person is already one of your legacy contacts");
        }
        Set<UUID> chosen = requireEligibleVaults(ownerId, vaultIds);
        Instant now = Instant.now(clock);
        ensurePlan(ownerId, now);
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO legacy_contacts (id, owner_id, contact_id, created_at) VALUES (?, ?, ?, ?)",
                id, ownerId, contact.getId(), Timestamp.from(now));
        insertVaults(id, chosen);
        audit.record(AuditEventType.LEGACY_CONTACT_ADDED, ownerId, null, null,
                Map.of("contact", contact.getId().toString(), "vaults", chosen.size()));
        outbox.publish("legacy", ownerId, "legacy.contact.added",
                Map.of("ownerId", ownerId.toString(), "contactId", contact.getId().toString()));
        return contact(ownerId, id);
    }

    @Transactional
    public ContactView updateVaults(UUID ownerId, UUID contactRowId, List<UUID> vaultIds) {
        contact(ownerId, contactRowId); // 404 unless it's the caller's
        Set<UUID> chosen = requireEligibleVaults(ownerId, vaultIds);
        jdbc.update("DELETE FROM legacy_contact_vaults WHERE contact_row_id = ?", contactRowId);
        insertVaults(contactRowId, chosen);
        return contact(ownerId, contactRowId);
    }

    @Transactional
    public void removeContact(UUID ownerId, UUID contactRowId) {
        ContactView c = contact(ownerId, contactRowId);
        jdbc.update("DELETE FROM legacy_contacts WHERE id = ?", contactRowId);
        audit.record(AuditEventType.LEGACY_CONTACT_REMOVED, ownerId, null, null, Map.of("contact", c.userId().toString()));
    }

    /**
     * "I'm still here." Cancels a waiting period. After a release it also returns the plan to ACTIVE;
     * the access already given stays until the owner removes those viewers from their vaults.
     */
    @Transactional
    public PlanView checkIn(UUID ownerId) {
        Instant now = Instant.now(clock);
        ensurePlan(ownerId, now);
        String before = jdbc.queryForObject("SELECT state FROM legacy_plans WHERE owner_id = ? FOR UPDATE", String.class, ownerId);
        jdbc.update("""
                UPDATE legacy_plans SET state = 'ACTIVE', last_check_in_at = ?, waiting_started_at = NULL,
                       waiting_until = NULL, updated_at = ?
                WHERE owner_id = ?""", Timestamp.from(now), Timestamp.from(now), ownerId);
        audit.record(AuditEventType.LEGACY_CHECK_IN, ownerId, null, null);
        if (State.WAITING.name().equals(before)) {
            cancelled(ownerId);
        }
        return plan(ownerId);
    }

    // ---- Contact --------------------------------------------------------------------------------

    private List<NamedByView> namedBy(UUID contactId) {
        List<NamedByView> rows = jdbc.query("""
                        SELECT c.owner_id, COALESCE(p.state, 'ACTIVE') AS state, p.released_at
                        FROM legacy_contacts c LEFT JOIN legacy_plans p ON p.owner_id = c.owner_id
                        WHERE c.contact_id = ? ORDER BY c.created_at""",
                (rs, i) -> new NamedByView(rs.getObject("owner_id", UUID.class), null, State.valueOf(rs.getString("state")),
                        instant(rs.getTimestamp("released_at"))),
                contactId);
        Map<UUID, String> names = identity.displayNames(rows.stream().map(NamedByView::ownerId).toList());
        return rows.stream().map(r -> new NamedByView(r.ownerId(), names.get(r.ownerId()), r.state(), r.releasedAt())).toList();
    }

    // ---- Scheduled work (LegacyJob) -------------------------------------------------------------

    /** Owners inactive for too long enter the waiting period and are told. Returns how many. */
    @Transactional
    public int startDueWaits(int limit) {
        Instant now = Instant.now(clock);
        List<UUID> due = jdbc.queryForList("SELECT p.owner_id FROM legacy_plans p JOIN users u ON u.id = p.owner_id AND u.status = 'ACTIVE' "
                        + "WHERE p.state = 'ACTIVE' AND EXISTS (SELECT 1 FROM legacy_contacts c WHERE c.owner_id = p.owner_id) "
                        + "AND " + LAST_ACTIVITY + " < ? ORDER BY p.owner_id LIMIT ? FOR UPDATE OF p SKIP LOCKED",
                UUID.class, Timestamp.from(now.minus(props.inactiveAfter())), limit);
        Instant until = now.plus(props.waitingPeriod());
        for (UUID owner : due) {
            jdbc.update("""
                    UPDATE legacy_plans SET state = 'WAITING', waiting_started_at = ?, waiting_until = ?, updated_at = ?
                    WHERE owner_id = ?""", Timestamp.from(now), Timestamp.from(until), Timestamp.from(now), owner);
            audit.record(AuditEventType.LEGACY_WAITING_STARTED, null, null, null,
                    Map.of("owner", owner.toString(), "waitingUntil", until.toString()));
            outbox.publish("legacy", owner, "legacy.waiting", Map.of("ownerId", owner.toString(), "waitingUntil", until.toString()));
        }
        return due.size();
    }

    /** A sign-in or refresh during the waiting period cancels it, exactly like a check-in. */
    @Transactional
    public int cancelWaitsAfterActivity(int limit) {
        Instant now = Instant.now(clock);
        List<UUID> active = jdbc.queryForList("""
                        SELECT p.owner_id FROM legacy_plans p
                        WHERE p.state = 'WAITING'
                          AND (SELECT max(r.created_at) FROM refresh_tokens r WHERE r.user_id = p.owner_id) >= p.waiting_started_at
                        ORDER BY p.owner_id LIMIT ? FOR UPDATE OF p SKIP LOCKED""",
                UUID.class, limit);
        for (UUID owner : active) {
            jdbc.update("""
                    UPDATE legacy_plans SET state = 'ACTIVE', last_check_in_at = ?, waiting_started_at = NULL,
                           waiting_until = NULL, updated_at = ?
                    WHERE owner_id = ?""", Timestamp.from(now), Timestamp.from(now), owner);
            cancelled(owner);
        }
        return active.size();
    }

    /** Waiting periods that ended unchallenged: each contact becomes a viewer of their chosen vaults. */
    @Transactional
    public int releaseDue(int limit) {
        Instant now = Instant.now(clock);
        List<UUID> due = jdbc.queryForList("""
                        SELECT p.owner_id FROM legacy_plans p JOIN users u ON u.id = p.owner_id AND u.status = 'ACTIVE'
                        WHERE p.state = 'WAITING' AND p.waiting_until <= ?
                        ORDER BY p.owner_id LIMIT ? FOR UPDATE OF p SKIP LOCKED""",
                UUID.class, Timestamp.from(now), limit);
        for (UUID owner : due) {
            for (ContactView c : contacts(owner)) {
                if (identity.get(c.userId()).getStatus() != User.Status.ACTIVE) {
                    continue;
                }
                for (UUID vault : c.vaultIds()) {
                    vaults.grantLegacyAccess(vault, owner, c.userId());
                }
                outbox.publish("legacy", owner, "legacy.released",
                        Map.of("ownerId", owner.toString(), "contactId", c.userId().toString()));
            }
            jdbc.update("""
                    UPDATE legacy_plans SET state = 'RELEASED', released_at = ?, waiting_started_at = NULL,
                           waiting_until = NULL, updated_at = ?
                    WHERE owner_id = ?""", Timestamp.from(now), Timestamp.from(now), owner);
        }
        return due.size();
    }

    // ---- Helpers --------------------------------------------------------------------------------

    private void cancelled(UUID owner) {
        audit.record(AuditEventType.LEGACY_WAITING_CANCELLED, owner, null, null);
        outbox.publish("legacy", owner, "legacy.cancelled", Map.of("ownerId", owner.toString()));
    }

    private void ensurePlan(UUID ownerId, Instant now) {
        jdbc.update("""
                INSERT INTO legacy_plans (owner_id, state, last_check_in_at, created_at, updated_at)
                VALUES (?, 'ACTIVE', ?, ?, ?) ON CONFLICT (owner_id) DO NOTHING""",
                ownerId, Timestamp.from(now), Timestamp.from(now), Timestamp.from(now));
    }

    private Set<UUID> requireEligibleVaults(UUID ownerId, List<UUID> vaultIds) {
        Set<UUID> chosen = new LinkedHashSet<>(vaultIds == null ? List.of() : vaultIds);
        if (chosen.isEmpty()) {
            throw ApiException.badRequest("INVALID_VAULTS", "Choose at least one vault");
        }
        for (UUID vault : chosen) {
            if (!vaults.ownsServerVault(vault, ownerId)) {
                throw ApiException.badRequest("VAULT_NOT_ELIGIBLE",
                        "Choose vaults you own that aren't sealed. A sealed vault's key never reaches Lock, so it can't be passed on.");
            }
        }
        return chosen;
    }

    private void insertVaults(UUID contactRowId, Set<UUID> vaultIds) {
        for (UUID vault : vaultIds) {
            jdbc.update("INSERT INTO legacy_contact_vaults (contact_row_id, vault_id) VALUES (?, ?)", contactRowId, vault);
        }
    }

    private List<ContactView> contacts(UUID ownerId) {
        record Row(UUID id, UUID userId, Instant createdAt) {}
        List<Row> rows = jdbc.query("SELECT id, contact_id, created_at FROM legacy_contacts WHERE owner_id = ? ORDER BY created_at",
                (rs, i) -> new Row(rs.getObject("id", UUID.class), rs.getObject("contact_id", UUID.class),
                        instant(rs.getTimestamp("created_at"))), ownerId);
        Map<UUID, String> names = identity.displayNames(rows.stream().map(Row::userId).toList());
        List<ContactView> out = new ArrayList<>();
        for (Row r : rows) {
            List<UUID> vaultIds = jdbc.queryForList(
                    "SELECT vault_id FROM legacy_contact_vaults WHERE contact_row_id = ? ORDER BY vault_id", UUID.class, r.id());
            out.add(new ContactView(r.id(), r.userId(), names.get(r.userId()), vaultIds, r.createdAt()));
        }
        return out;
    }

    private ContactView contact(UUID ownerId, UUID contactRowId) {
        return contacts(ownerId).stream().filter(c -> c.id().equals(contactRowId)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Legacy contact"));
    }

    private static Instant instant(Timestamp t) {
        return t == null ? null : t.toInstant();
    }
}
