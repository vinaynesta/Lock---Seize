package app.lock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.lock.email.LogEmailSender;
import app.lock.support.IntegrationTest;
import com.jayway.jsonpath.JsonPath;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * Roadmap 9.1: a new account gets a "confirm your email" link. Until it's used, the account can't be
 * invited, named as a legacy contact, or sent a password reset.
 */
class EmailVerificationIntegrationTest extends IntegrationTest {

    private static final Pattern TOKEN = Pattern.compile("verify-email\\?token=([A-Za-z0-9_%\\-]+)");

    @Autowired
    LogEmailSender mail;

    private record Fresh(UUID id, String email, RequestPostProcessor auth) {}

    /** Signs up without the test helper, so the address stays unconfirmed. */
    private Fresh signUp(String name) throws Exception {
        String email = name.toLowerCase() + "-" + UUID.randomUUID() + "@example.com";
        String token = JsonPath.read(mvc.perform(json(post("/auth/register"), """
                        {"email":"%s","password":"correct-horse-battery","displayName":"%s","birthDate":"1990-01-01"}"""
                        .formatted(email, name)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.accessToken");
        UUID id = UUID.fromString(com.nimbusds.jwt.SignedJWT.parse(token).getJWTClaimsSet().getSubject());
        return new Fresh(id, email, org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors
                .jwt().jwt(j -> j.subject(id.toString())));
    }

    private String linkSentTo(String email) {
        LogEmailSender.Message m = mail.sent().reversed().stream()
                .filter(x -> x.to().equals(email) && x.subject().equals("Confirm your email for Lock"))
                .findFirst().orElseThrow();
        Matcher matcher = TOKEN.matcher(m.body());
        assertThat(matcher.find()).isTrue();
        return URLDecoder.decode(matcher.group(1), StandardCharsets.UTF_8);
    }

    private void verify(String token, int expectedStatus) throws Exception {
        mvc.perform(json(post("/auth/verify-email"), """
                {"token":"%s"}""".formatted(token))).andExpect(status().is(expectedStatus));
    }

    @Test
    void newAccount_isUnconfirmed_untilTheLinkIsUsed() throws Exception {
        TestUser owner = register("Owner");
        String vault = read(mvc.perform(json(post("/vaults"), """
                        {"type":"SHARED","name":"Family"}""").with(owner.auth()))
                .andReturn().getResponse().getContentAsString(), "$.id");
        Fresh kim = signUp("Kim");
        drainOutbox();
        String token = linkSentTo(kim.email());
        // Only a hash of the token is stored.
        assertThat(jdbc.queryForObject("SELECT count(*) FROM email_verification_tokens WHERE token_hash = ?", Integer.class, token))
                .isZero();

        mvc.perform(get("/auth/me").with(kim.auth())).andExpect(jsonPath("$.emailVerified").value(false));
        // Unconfirmed: can't be invited, and a reset request sends nothing.
        mvc.perform(json(post("/vaults/" + vault + "/members"), """
                        {"email":"%s"}""".formatted(kim.email())).with(owner.auth()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("EMAIL_NOT_VERIFIED"));
        int before = mail.sent().size();
        mvc.perform(json(post("/auth/password-reset"), """
                {"email":"%s"}""".formatted(kim.email()))).andExpect(status().isAccepted());
        drainOutbox();
        assertThat(mail.sent()).hasSize(before);

        verify(token, 200);
        mvc.perform(get("/auth/me").with(kim.auth())).andExpect(jsonPath("$.emailVerified").value(true));
        mvc.perform(json(post("/vaults/" + vault + "/members"), """
                        {"email":"%s"}""".formatted(kim.email())).with(owner.auth()))
                .andExpect(status().isCreated());
        // A link works once.
        verify(token, 400);
    }

    @Test
    void resend_replacesTheOldLink_andIsLimited() throws Exception {
        Fresh lee = signUp("Lee");
        drainOutbox();
        String first = linkSentTo(lee.email());
        mvc.perform(post("/auth/verify-email/resend").with(lee.auth())).andExpect(status().isAccepted());
        drainOutbox();
        String second = linkSentTo(lee.email());
        assertThat(second).isNotEqualTo(first);
        verify(first, 400); // only the newest link works
        mvc.perform(post("/auth/verify-email/resend").with(lee.auth())).andExpect(status().isAccepted());
        mvc.perform(post("/auth/verify-email/resend").with(lee.auth())).andExpect(status().isAccepted());
        mvc.perform(post("/auth/verify-email/resend").with(lee.auth()))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void expiredLinks_andConfirmedAccounts_areHandled() throws Exception {
        Fresh max = signUp("Max");
        drainOutbox();
        String token = linkSentTo(max.email());
        clock.advance(Duration.ofHours(49));
        verify(token, 400);
        verify("not-a-real-token", 400);

        TestUser done = register("Done"); // the helper confirms the address
        mvc.perform(post("/auth/verify-email/resend").with(done.auth()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ALREADY_VERIFIED"));
    }
}
