package app.lock.assistant;

import app.lock.common.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Settings → Assistants (roadmap 12.1): the member's own assistant tokens. Signed-in app sessions only. */
@RestController
public class AssistantTokenController {

    private final AssistantTokenService tokens;

    public AssistantTokenController(AssistantTokenService tokens) {
        this.tokens = tokens;
    }

    @GetMapping("/account/assistant-tokens")
    public List<AssistantTokenService.TokenView> list(@AuthenticationPrincipal Jwt jwt) {
        return tokens.list(CurrentUser.id(jwt));
    }

    @PostMapping("/account/assistant-tokens")
    @ResponseStatus(HttpStatus.CREATED)
    public AssistantTokenService.CreatedToken create(@AuthenticationPrincipal Jwt jwt,
                                                     @RequestHeader(value = "X-MFA-Code", required = false) String mfaCode,
                                                     @Valid @RequestBody CreateRequest req) {
        return tokens.create(CurrentUser.id(jwt), req.password(), mfaCode, req.name(), req.scopes(), req.vaultIds(),
                req.expiresInDays());
    }

    @DeleteMapping("/account/assistant-tokens/{tokenId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID tokenId) {
        tokens.revoke(CurrentUser.id(jwt), tokenId);
    }

    /** {@code scopes}: e.g. "lock.vaults.read", "lock.memories.read". {@code expiresInDays}: 1–365, default 90. */
    public record CreateRequest(@NotBlank String password, @NotBlank @Size(max = 100) String name,
                                @Size(max = 10) List<String> scopes, @Size(max = 100) List<UUID> vaultIds, Integer expiresInDays) {}
}
