package app.lock.assistant;

import app.lock.security.RateLimiter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;

/**
 * The assistant API's own security chain (roadmap 12.1). It matches only {@code /assistant/v1/**} and
 * accepts only assistant tokens; the main chain keeps accepting only the app's JWTs. Neither kind of
 * token works on the other's endpoints.
 */
@Configuration
public class AssistantSecurityConfig {

    @Bean
    @Order(1)
    SecurityFilterChain assistantFilterChain(HttpSecurity http, AssistantTokenService tokens, RateLimiter limiter) throws Exception {
        app.lock.config.SecurityConfig.apiHeaders(http);
        return http
                .securityMatcher("/assistant/v1/**")
                .csrf(csrf -> csrf.disable())
                .cors(cors -> cors.disable()) // called by a local MCP server, never by a browser
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .addFilterBefore(new AssistantTokenFilter(tokens, limiter), AnonymousAuthenticationFilter.class)
                .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                .build();
    }
}
