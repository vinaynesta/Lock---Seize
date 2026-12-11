package app.lock.assistant;

import app.lock.security.RateLimiter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Authenticates {@code /assistant/v1/**} with an assistant token (roadmap 12.1). Not a bean on purpose:
 * it runs only in the assistant security chain, so these tokens never work on the rest of the API.
 * Each token is rate-limited on its own, so one busy assistant can't slow anyone else down.
 */
class AssistantTokenFilter extends OncePerRequestFilter {

    static final int REQUESTS_PER_MINUTE = 120;

    private final AssistantTokenService tokens;
    private final RateLimiter limiter;

    AssistantTokenFilter(AssistantTokenService tokens, RateLimiter limiter) {
        this.tokens = tokens;
        this.limiter = limiter;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        String raw = header != null && header.startsWith("Bearer ") ? header.substring(7).trim() : null;
        AssistantPrincipal principal = tokens.authenticate(raw);
        if (principal == null) {
            problem(response, 401, "Unauthorized", "INVALID_ASSISTANT_TOKEN",
                    "Missing, unknown, expired or revoked assistant token. Create one in Lock: Settings → Assistants.");
            return;
        }
        Duration wait = limiter.tryAcquire("assistant:" + principal.tokenId(), REQUESTS_PER_MINUTE, Duration.ofMinutes(1));
        if (!wait.isZero()) {
            long seconds = Math.max(1, (wait.toMillis() + 999) / 1000);
            response.setHeader(HttpHeaders.RETRY_AFTER, String.valueOf(seconds));
            problem(response, 429, "Too Many Requests", "RATE_LIMITED", "Too many requests; retry in " + seconds + " seconds");
            return;
        }
        SecurityContextHolder.getContext().setAuthentication(new AssistantAuthentication(principal));
        try {
            chain.doFilter(request, response);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    private static void problem(HttpServletResponse response, int status, String title, String code, String detail) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        response.getWriter().write("""
                {"status":%d,"title":"%s","code":"%s","detail":"%s"}""".formatted(status, title, code, detail.replace("\"", "'")));
    }
}
