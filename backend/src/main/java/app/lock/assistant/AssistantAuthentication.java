package app.lock.assistant;

import java.util.List;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

/** Spring Security wrapper for a valid assistant token. */
class AssistantAuthentication extends AbstractAuthenticationToken {

    private final AssistantPrincipal principal;

    AssistantAuthentication(AssistantPrincipal principal) {
        super(List.of(new SimpleGrantedAuthority("ROLE_ASSISTANT")));
        this.principal = principal;
        setAuthenticated(true);
    }

    @Override
    public Object getCredentials() {
        return "";
    }

    @Override
    public AssistantPrincipal getPrincipal() {
        return principal;
    }
}
