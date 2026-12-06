package app.lock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.lock.support.IntegrationTest;
import org.junit.jupiter.api.Test;

/** Roadmap 7.4: vault roles (owner, contributor, viewer) and a per-memory audience that only widens. */
class VaultRolesAndAudienceIntegrationTest extends IntegrationTest {

    @Test
    void viewer_readsAndReflects_butCannotAddMemories() throws Exception {
        TestUser owner = register("Olga");
        TestUser grandma = register("Grandma");
        String vault = sharedVault(owner, grandma);

        mvc.perform(json(patch("/vaults/" + vault + "/members/" + grandma.id()), """
                        {"role":"VIEWER"}""").with(owner.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("VIEWER"));
        // Only the owner changes roles, and nobody can be made owner.
        mvc.perform(json(patch("/vaults/" + vault + "/members/" + owner.id()), """
                        {"role":"VIEWER"}""").with(grandma.auth()))
                .andExpect(status().isForbidden());
        mvc.perform(json(patch("/vaults/" + vault + "/members/" + grandma.id()), """
                        {"role":"OWNER"}""").with(owner.auth()))
                .andExpect(status().isBadRequest());

        mvc.perform(json(post("/vaults/" + vault + "/memories"), """
                        {"title":"Not allowed"}""").with(grandma.auth()))
                .andExpect(status().isForbidden());

        String memory = createMemory(owner, vault, "First steps");
        lockNow(owner, memory);
        mvc.perform(get("/memories/" + memory).with(grandma.auth())).andExpect(status().isOk());
        mvc.perform(json(post("/memories/" + memory + "/reflections"), """
                        {"body":"So proud"}""").with(grandma.auth()))
                .andExpect(status().isCreated());
    }

    @Test
    void invite_canStartAsViewer() throws Exception {
        TestUser owner = register("Omar");
        TestUser uncle = register("Uncle");
        String vault = sharedVault(owner);
        mvc.perform(json(post("/vaults/" + vault + "/members"), """
                        {"email":"%s","role":"VIEWER"}""".formatted(uncle.email())).with(owner.auth()))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.role").value("VIEWER"));
    }

    @Test
    void selectedAudience_hidesTheMemory_fromEveryoneElse() throws Exception {
        TestUser mum = register("Mum");
        TestUser dad = register("Dad");
        TestUser kid = register("Kid");
        String vault = sharedVault(mum, dad, kid);
        String memory = createMemory(mum, vault, "Surprise party plans");

        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"SELECTED","userIds":["%s"]}""".formatted(dad.id())).with(mum.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.audience").value("SELECTED"))
                .andExpect(jsonPath("$.audienceUserIds[0]").value(dad.id().toString()));
        lockNow(mum, memory);

        mvc.perform(get("/memories/" + memory).with(dad.auth())).andExpect(status().isOk());
        // Outside the audience it looks exactly like a memory that doesn't exist.
        mvc.perform(get("/memories/" + memory).with(kid.auth())).andExpect(status().isNotFound());
        mvc.perform(get("/memories/" + memory + "/relive").with(kid.auth())).andExpect(status().isNotFound());
        mvc.perform(get("/vaults/" + vault + "/memories").with(kid.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/vaults/" + vault + "/search").param("q", "surprise").with(kid.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/vaults/" + vault + "/search").param("q", "surprise").with(dad.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void afterDraft_theAudienceWidens_butNeverNarrows() throws Exception {
        TestUser mum = register("Maya");
        TestUser dad = register("Dev");
        TestUser kid = register("Kai");
        String vault = sharedVault(mum, dad, kid);
        String memory = createMemory(mum, vault, "Our news");
        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"SELECTED","userIds":["%s"]}""".formatted(dad.id())).with(mum.auth()))
                .andExpect(status().isOk());
        lockNow(mum, memory);

        // Removing dad, or going back from everyone, is refused.
        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"SELECTED","userIds":["%s"]}""".formatted(kid.id())).with(mum.auth()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("AUDIENCE_CANNOT_NARROW"));
        // Adding the kid is fine, then opening it to everyone.
        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"SELECTED","userIds":["%s","%s"]}""".formatted(dad.id(), kid.id())).with(mum.auth()))
                .andExpect(status().isOk());
        mvc.perform(get("/memories/" + memory).with(kid.auth())).andExpect(status().isOk());
        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"EVERYONE"}""").with(mum.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.audience").value("EVERYONE"));
        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"SELECTED","userIds":["%s"]}""".formatted(dad.id())).with(mum.auth()))
                .andExpect(status().isConflict());

        // The database refuses a narrowing too, whatever the application does.
        assertThatThrownBy(() -> jdbc.update("DELETE FROM memory_audience WHERE memory_id = ?::uuid", memory))
                .hasMessageContaining("LOCK_IMMUTABLE");
        assertThatThrownBy(() -> jdbc.update("UPDATE memories SET audience = 'SELECTED' WHERE id = ?::uuid", memory))
                .hasMessageContaining("LOCK_IMMUTABLE");
    }

    @Test
    void onlyTheCreator_setsTheAudience_toActiveMembers() throws Exception {
        TestUser mum = register("Mona");
        TestUser dad = register("Dan");
        TestUser stranger = register("Stranger");
        String vault = sharedVault(mum, dad);
        String memory = createMemory(mum, vault, "Draft");

        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"SELECTED","userIds":["%s"]}""".formatted(stranger.id())).with(mum.auth()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_AUDIENCE"));
        // A draft can change freely, including narrowing back.
        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"SELECTED","userIds":["%s"]}""".formatted(dad.id())).with(mum.auth()))
                .andExpect(status().isOk());
        mvc.perform(json(put("/memories/" + memory + "/audience"), """
                        {"audience":"EVERYONE"}""").with(mum.auth()))
                .andExpect(status().isOk());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM memory_audience WHERE memory_id = ?::uuid", Integer.class, memory))
                .isZero();
    }
}
