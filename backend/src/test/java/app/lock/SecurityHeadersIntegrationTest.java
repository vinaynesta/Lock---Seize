package app.lock;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import app.lock.support.IntegrationTest;
import org.junit.jupiter.api.Test;

/** Roadmap 9.7: security headers on the API (both security chains); Swagger UI keeps working. */
class SecurityHeadersIntegrationTest extends IntegrationTest {

    @Test
    void apiResponses_carryStrictHeaders() throws Exception {
        mvc.perform(get("/actuator/health").secure(true))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"))
                .andExpect(header().string("X-Frame-Options", "DENY"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Referrer-Policy", "no-referrer"))
                .andExpect(header().string("Strict-Transport-Security", "max-age=31536000 ; includeSubDomains"))
                .andExpect(header().string("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()"));
    }

    @Test
    void assistantApi_carriesThemToo_evenOnErrors() throws Exception {
        mvc.perform(get("/assistant/v1/vaults").secure(true))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("X-Frame-Options", "DENY"))
                .andExpect(header().exists("Content-Security-Policy"));
    }

    @Test
    void swaggerUi_isNotBlockedByTheApiPolicy() throws Exception {
        mvc.perform(get("/v3/api-docs"))
                .andExpect(header().doesNotExist("Content-Security-Policy"));
    }
}
