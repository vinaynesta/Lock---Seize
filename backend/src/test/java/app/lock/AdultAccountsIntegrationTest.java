package app.lock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.lock.support.IntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Roadmap 6.5: accounts are for adults only; the date of birth is checked and never stored. */
class AdultAccountsIntegrationTest extends IntegrationTest {

    private String body(String email, String birthDate) {
        String dob = birthDate == null ? "" : ",\"birthDate\":\"" + birthDate + "\"";
        return """
                {"email":"%s","password":"correct-horse-battery","displayName":"Kim"%s}""".formatted(email, dob);
    }

    @Test
    void underEighteen_isRefused_withoutNamingTheLimit() throws Exception {
        // The clock is 2026-06-15: this person turns 18 tomorrow.
        String email = "kim-" + UUID.randomUUID() + "@example.com";
        String error = mvc.perform(json(post("/auth/register"), body(email, "2008-06-16")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("AGE_REQUIREMENT"))
                .andReturn().getResponse().getContentAsString();
        assertThat(error).doesNotContain("18");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE email = ?", Integer.class, email)).isZero();
    }

    @Test
    void eighteenToday_isAccepted_andOnlyTheCheckIsKept() throws Exception {
        String email = "kim-" + UUID.randomUUID() + "@example.com";
        mvc.perform(json(post("/auth/register"), body(email, "2008-06-15")))
                .andExpect(status().isCreated());
        assertThat(jdbc.queryForObject("SELECT adult_confirmed_at IS NOT NULL FROM users WHERE email = ?", Boolean.class, email)).isTrue();
        // No column holds the date of birth.
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_name = 'users' AND column_name ILIKE '%birth%'""", Integer.class)).isZero();
    }

    @Test
    void missingOrImpossibleDates_areRefused() throws Exception {
        mvc.perform(json(post("/auth/register"), body("a-" + UUID.randomUUID() + "@example.com", null)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_BIRTH_DATE"));
        mvc.perform(json(post("/auth/register"), body("b-" + UUID.randomUUID() + "@example.com", "2030-01-01")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_BIRTH_DATE"));
    }
}
