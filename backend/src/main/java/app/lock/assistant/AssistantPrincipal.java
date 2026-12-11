package app.lock.assistant;

import app.lock.common.ApiException;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;

/** The member an assistant token acts for, with what the member allowed it (roadmap 12.1). */
public record AssistantPrincipal(UUID userId, UUID tokenId, Set<AssistantScope> scopes, Set<UUID> vaultIds) {

    public void require(AssistantScope scope) {
        if (!scopes.contains(scope)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "SCOPE_NOT_GRANTED",
                    "This assistant token doesn't have " + scope.value() + ". Create a token with it in Settings → Assistants.");
        }
    }

    /** A vault outside the allowlist looks like one that doesn't exist, as for non-members. */
    public void requireVault(UUID vaultId) {
        if (!vaultIds.contains(vaultId)) {
            throw ApiException.notFound("Vault");
        }
    }

    public boolean has(AssistantScope scope) {
        return scopes.contains(scope);
    }
}
