package app.lock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.lock.support.IntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Roadmap 12.1–12.2: assistant tokens and the assistant API used by the Lock MCP server. Scopes and the
 * vault allowlist are checked first; the app's own rules (membership, drafts, audience) still apply.
 */
class AssistantApiIntegrationTest extends IntegrationTest {

    private String createToken(TestUser user, String scopes, String... vaults) throws Exception {
        String vaultList = String.join(",", java.util.Arrays.stream(vaults).map(v -> "\"" + v + "\"").toList());
        String body = """
                {"password":"%s","name":"Claude","scopes":[%s],"vaultIds":[%s]}""".formatted(user.password(), scopes, vaultList);
        return read(mvc.perform(json(post("/account/assistant-tokens"), body).with(user.auth()))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.token").value(org.hamcrest.Matchers.startsWith("lka_")))
                .andReturn().getResponse().getContentAsString(), "$.token");
    }

    private static MockHttpServletRequestBuilder as(String token, MockHttpServletRequestBuilder req) {
        return req.header("Authorization", "Bearer " + token);
    }

    @Test
    void readTools_seeOnlyAllowedVaults_andRespectTheAppsRules() throws Exception {
        TestUser ana = register("Ana");
        TestUser bo = register("Bo");
        String personal = personalVault(ana);
        String shared = sharedVault(ana, bo);
        String mine = createMemory(ana, personal, "Lisbon trip");
        createMemory(ana, shared, "Not for the assistant");
        String token = createToken(ana, "\"lock.vaults.read\",\"lock.memories.read\"", personal);

        mvc.perform(as(token, get("/assistant/v1/me")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scopes[0]").value("lock.memories.read"))
                .andExpect(jsonPath("$.vaultIds[0]").value(personal));
        mvc.perform(as(token, get("/assistant/v1/vaults")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(personal))
                .andExpect(jsonPath("$[0].role").value("owner"));
        mvc.perform(as(token, get("/assistant/v1/vaults/" + personal + "/memories")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.memories[0].title").value("Lisbon trip"))
                .andExpect(jsonPath("$.memories[0].writtenByYou").value(true));
        mvc.perform(as(token, get("/assistant/v1/vaults/" + personal + "/search").param("q", "lisbon")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
        mvc.perform(as(token, get("/assistant/v1/memories/" + mine)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.thought").value("Nervous but excited"))
                .andExpect(jsonPath("$.coordinates").doesNotExist());

        // A vault outside the allowlist doesn't exist for the token, even though Ana is a member.
        mvc.perform(as(token, get("/assistant/v1/vaults/" + shared + "/memories"))).andExpect(status().isNotFound());
        // No write scope: no drafts.
        mvc.perform(as(token, json(post("/assistant/v1/vaults/" + personal + "/drafts"), "{\"title\":\"x\"}")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("SCOPE_NOT_GRANTED"));
    }

    @Test
    void tokens_workOnlyOnTheAssistantApi_andAppTokensDontWorkThere() throws Exception {
        TestUser ana = register("Ana");
        String vault = personalVault(ana);
        String token = createToken(ana, "\"lock.vaults.read\"", vault);

        mvc.perform(as(token, get("/vaults"))).andExpect(status().isUnauthorized());
        mvc.perform(get("/assistant/v1/vaults").with(ana.auth())).andExpect(status().isUnauthorized());
        mvc.perform(get("/assistant/v1/vaults")).andExpect(status().isUnauthorized());
        mvc.perform(as("lka_not-a-real-token", get("/assistant/v1/vaults"))).andExpect(status().isUnauthorized());
        // Only a hash is stored.
        assertThat(jdbc.queryForObject("SELECT count(*) FROM assistant_tokens WHERE token_hash = ?", Integer.class, token)).isZero();
    }

    @Test
    void writeTools_makeDraftsOnly_andReflectionsNeedConfirmation() throws Exception {
        TestUser ana = register("Ana");
        String vault = personalVault(ana);
        String locked = createMemory(ana, vault, "First day at school");
        lockNow(ana, locked);
        String token = createToken(ana, "\"lock.memories.read\",\"lock.drafts.write\",\"lock.reflections.write\"", vault);

        String draft = read(mvc.perform(as(token, json(post("/assistant/v1/vaults/" + vault + "/drafts"), """
                        {"title":"Notes from our call","thought":"Grandma's recipe"}""")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.state").value("DRAFT"))
                .andReturn().getResponse().getContentAsString(), "$.id");
        mvc.perform(as(token, json(patch("/assistant/v1/drafts/" + draft), """
                        {"feeling":"grateful"}""")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.feeling").value("grateful"))
                .andExpect(jsonPath("$.thought").value("Grandma's recipe"));
        // Locked memories can't be edited, and there's no lock endpoint at all.
        mvc.perform(as(token, json(patch("/assistant/v1/drafts/" + locked), "{\"title\":\"changed\"}")))
                .andExpect(status().isConflict());
        mvc.perform(as(token, post("/assistant/v1/memories/" + draft + "/lock"))).andExpect(status().isNotFound());

        mvc.perform(as(token, json(post("/assistant/v1/memories/" + locked + "/reflections"), """
                        {"body":"Still makes me smile"}""")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("CONFIRMATION_REQUIRED"));
        mvc.perform(as(token, json(post("/assistant/v1/memories/" + locked + "/reflections"), """
                        {"body":"Still makes me smile","confirmed":true}""")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.writtenByYou").value(true));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM audit_events WHERE event_type = 'ASSISTANT_ACCESS' AND actor_id = ?",
                Integer.class, ana.id())).isEqualTo(3);
    }

    @Test
    void audience_isRespected_throughTheAssistant() throws Exception {
        TestUser mum = register("Mum");
        TestUser dad = register("Dad");
        TestUser kid = register("Kid");
        String vault = sharedVault(mum, dad, kid);
        String surprise = createMemory(mum, vault, "Surprise party");
        mvc.perform(json(put("/memories/" + surprise + "/audience"), """
                        {"audience":"SELECTED","userIds":["%s"]}""".formatted(dad.id())).with(mum.auth()))
                .andExpect(status().isOk());
        lockNow(mum, surprise);
        String kidToken = createToken(kid, "\"lock.memories.read\"", vault);
        mvc.perform(as(kidToken, get("/assistant/v1/memories/" + surprise))).andExpect(status().isNotFound());
        mvc.perform(as(kidToken, get("/assistant/v1/vaults/" + vault + "/memories")))
                .andExpect(jsonPath("$.memories.length()").value(0));
    }

    @Test
    void revokingOrChangingThePassword_endsTheToken() throws Exception {
        TestUser ana = register("Ana");
        String vault = personalVault(ana);
        String first = createToken(ana, "\"lock.vaults.read\"", vault);
        String id = read(mvc.perform(get("/account/assistant-tokens").with(ana.auth()))
                .andExpect(jsonPath("$[0].vaultIds[0]").value(vault))
                .andReturn().getResponse().getContentAsString(), "$[0].id");
        mvc.perform(delete("/account/assistant-tokens/" + id).with(ana.auth())).andExpect(status().isNoContent());
        mvc.perform(as(first, get("/assistant/v1/vaults"))).andExpect(status().isUnauthorized());

        String second = createToken(ana, "\"lock.vaults.read\"", vault);
        mvc.perform(as(second, get("/assistant/v1/vaults"))).andExpect(status().isOk());
        mvc.perform(json(post("/auth/change-password"), """
                        {"currentPassword":"%s","newPassword":"a-brand-new-password"}""".formatted(ana.password())).with(ana.auth()))
                .andExpect(status().isOk());
        mvc.perform(as(second, get("/assistant/v1/vaults"))).andExpect(status().isUnauthorized());
    }

    @Test
    void creating_needsThePassword_andRefusesOthersVaults() throws Exception {
        TestUser ana = register("Ana");
        TestUser bo = register("Bo");
        mvc.perform(json(post("/account/assistant-tokens"), """
                        {"password":"wrong-password","name":"x","scopes":["lock.vaults.read"],"vaultIds":["%s"]}""".formatted(personalVault(ana)))
                        .with(ana.auth()))
                .andExpect(status().is4xxClientError());
        mvc.perform(json(post("/account/assistant-tokens"), """
                        {"password":"%s","name":"x","scopes":["lock.vaults.read"],"vaultIds":["%s"]}""".formatted(ana.password(), personalVault(bo)))
                        .with(ana.auth()))
                .andExpect(status().isNotFound());
        mvc.perform(json(post("/account/assistant-tokens"), """
                        {"password":"%s","name":"x","scopes":["lock.everything"],"vaultIds":["%s"]}""".formatted(ana.password(), personalVault(ana)))
                        .with(ana.auth()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_SCOPE"));
    }
}
