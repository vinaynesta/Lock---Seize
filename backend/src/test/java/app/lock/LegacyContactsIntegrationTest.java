package app.lock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.lock.legacy.LegacyService;
import app.lock.support.IntegrationTest;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * Roadmap 7.3: legacy contacts. 90 days without any sign-in, refresh or check-in starts a 30-day waiting
 * period; any activity cancels it; only an unchallenged wait gives the contacts read-only access.
 */
class LegacyContactsIntegrationTest extends IntegrationTest {

    @Autowired
    LegacyService legacy;

    private void addContact(TestUser owner, TestUser contact, String vault) throws Exception {
        mvc.perform(json(post("/account/legacy/contacts"), """
                        {"email":"%s","vaultIds":["%s"]}""".formatted(contact.email(), vault)).with(owner.auth()))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.userId").value(contact.id().toString()));
    }

    @Test
    void fullCycle_waitCancelledByCheckInOrSignIn_thenReleasedAsViewer() throws Exception {
        TestUser ann = register("Ann");
        TestUser ben = register("Ben");
        String vault = personalVault(ann);
        String memory = createMemory(ann, vault, "Letters to Ben");
        lockNow(ann, memory);
        addContact(ann, ben, vault);

        mvc.perform(get("/account/legacy").with(ann.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("ACTIVE"))
                .andExpect(jsonPath("$.contacts.length()").value(1));
        mvc.perform(get("/account/legacy").with(ben.auth()))
                .andExpect(jsonPath("$.namedBy[0].ownerId").value(ann.id().toString()));

        // 1. Inactive for 90+ days: the waiting period starts. An explicit check-in cancels it.
        clock.advance(Duration.ofDays(91));
        assertThat(legacy.startDueWaits(100)).isEqualTo(1);
        mvc.perform(get("/account/legacy").with(ann.auth())).andExpect(jsonPath("$.state").value("WAITING"));
        mvc.perform(post("/account/legacy/check-in").with(ann.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("ACTIVE"));

        // 2. Inactive again; this time signing in cancels it.
        clock.advance(Duration.ofDays(91));
        assertThat(legacy.startDueWaits(100)).isEqualTo(1);
        mvc.perform(get("/vaults/" + vault).with(ben.auth())).andExpect(status().isNotFound());
        mvc.perform(json(post("/auth/login"), """
                        {"email":"%s","password":"%s"}""".formatted(ann.email(), ann.password())))
                .andExpect(status().isOk());
        assertThat(legacy.cancelWaitsAfterActivity(100)).isEqualTo(1);
        assertThat(legacy.releaseDue(100)).isZero();

        // 3. Inactive again and the wait runs out: Ben becomes a viewer of the chosen vault.
        clock.advance(Duration.ofDays(91));
        assertThat(legacy.startDueWaits(100)).isEqualTo(1);
        clock.advance(Duration.ofDays(29));
        assertThat(legacy.releaseDue(100)).isZero();
        clock.advance(Duration.ofDays(2));
        assertThat(legacy.cancelWaitsAfterActivity(100)).isZero();
        assertThat(legacy.releaseDue(100)).isEqualTo(1);

        mvc.perform(get("/vaults/" + vault).with(ben.auth())).andExpect(status().isOk());
        mvc.perform(get("/memories/" + memory).with(ben.auth())).andExpect(status().isOk());
        mvc.perform(json(post("/vaults/" + vault + "/memories"), """
                        {"title":"Not allowed"}""").with(ben.auth()))
                .andExpect(status().isForbidden());
        assertThat(jdbc.queryForObject("SELECT role FROM vault_members WHERE vault_id = ?::uuid AND user_id = ?",
                String.class, vault, ben.id())).isEqualTo("VIEWER");

        drainOutbox();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM notifications WHERE user_id = ? AND category = 'LEGACY'",
                Integer.class, ben.id())).isEqualTo(2); // named, then released
        assertThat(jdbc.queryForObject("SELECT count(*) FROM notifications WHERE user_id = ? AND category = 'LEGACY'",
                Integer.class, ann.id())).isPositive();
    }

    @Test
    void contacts_areValidated() throws Exception {
        TestUser ann = register("Ana");
        TestUser ben = register("Bo");
        String annVault = personalVault(ann);
        String benVault = personalVault(ben);

        mvc.perform(json(post("/account/legacy/contacts"), """
                        {"email":"%s","vaultIds":["%s"]}""".formatted(ann.email(), annVault)).with(ann.auth()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_CONTACT"));
        // Only vaults the owner owns.
        mvc.perform(json(post("/account/legacy/contacts"), """
                        {"email":"%s","vaultIds":["%s"]}""".formatted(ben.email(), benVault)).with(ann.auth()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VAULT_NOT_ELIGIBLE"));
        mvc.perform(json(post("/account/legacy/contacts"), """
                        {"email":"%s","vaultIds":[]}""".formatted(ben.email())).with(ann.auth()))
                .andExpect(status().isBadRequest());

        addContact(ann, ben, annVault);
        mvc.perform(json(post("/account/legacy/contacts"), """
                        {"email":"%s","vaultIds":["%s"]}""".formatted(ben.email(), annVault)).with(ann.auth()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ALREADY_CONTACT"));

        String contactId = read(mvc.perform(get("/account/legacy").with(ann.auth()))
                .andReturn().getResponse().getContentAsString(), "$.contacts[0].id");
        // Another user can't remove it; the owner can.
        mvc.perform(delete("/account/legacy/contacts/" + contactId).with(ben.auth())).andExpect(status().isNotFound());
        mvc.perform(delete("/account/legacy/contacts/" + contactId).with(ann.auth())).andExpect(status().isNoContent());

        // With no contacts left, inactivity starts nothing.
        clock.advance(Duration.ofDays(200));
        assertThat(legacy.startDueWaits(100)).isZero();
    }
}
