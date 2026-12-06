package app.lock;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.lock.support.IntegrationTest;
import org.junit.jupiter.api.Test;

/** Photo-first timeline cards (UI redesign): each summary carries its first usable photo, and only that. */
class TimelineCoverIntegrationTest extends IntegrationTest {

    @Test
    void summary_carriesItsFirstPhoto_asCover() throws Exception {
        TestUser ana = register("Ana");
        String vault = personalVault(ana);
        String memory = createMemory(ana, vault, "Beach day");
        String first = uploadPhoto(ana, memory, "first-photo".getBytes());
        uploadPhoto(ana, memory, "second-photo".getBytes());
        createMemory(ana, vault, "No photos");

        mvc.perform(get("/vaults/" + vault + "/memories").with(ana.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.title == 'Beach day')].assets.length()").value(1))
                .andExpect(jsonPath("$[?(@.title == 'Beach day')].assets[0].id").value(first))
                .andExpect(jsonPath("$[?(@.title == 'No photos')].assets.length()").value(0));
    }

    @Test
    void closedTimeCapsule_showsNoCover() throws Exception {
        TestUser bo = register("Bo");
        String vault = personalVault(bo);
        String memory = read(mvc.perform(json(post("/vaults/" + vault + "/memories"), """
                        {"title":"For later","revealAt":"2030-01-01T00:00:00Z"}""").with(bo.auth()))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        uploadPhoto(bo, memory, "secret".getBytes());
        lockNow(bo, memory);

        mvc.perform(get("/vaults/" + vault + "/memories").with(bo.auth()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].sealedCapsule").value(true))
                .andExpect(jsonPath("$[0].assets.length()").value(0));
    }
}
