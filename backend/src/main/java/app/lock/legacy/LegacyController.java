package app.lock.legacy;

import app.lock.common.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Legacy contacts (roadmap 7.3): the caller's plan, the people they named, and who named them. */
@RestController
public class LegacyController {

    private final LegacyService legacy;

    public LegacyController(LegacyService legacy) {
        this.legacy = legacy;
    }

    @GetMapping("/account/legacy")
    public LegacyService.PlanView plan(@AuthenticationPrincipal Jwt jwt) {
        return legacy.plan(CurrentUser.id(jwt));
    }

    @PostMapping("/account/legacy/contacts")
    @ResponseStatus(HttpStatus.CREATED)
    public LegacyService.ContactView add(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ContactRequest req) {
        return legacy.addContact(CurrentUser.id(jwt), req.email(), req.vaultIds());
    }

    @PutMapping("/account/legacy/contacts/{contactId}")
    public LegacyService.ContactView update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID contactId,
                                            @Valid @RequestBody VaultsRequest req) {
        return legacy.updateVaults(CurrentUser.id(jwt), contactId, req.vaultIds());
    }

    @DeleteMapping("/account/legacy/contacts/{contactId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID contactId) {
        legacy.removeContact(CurrentUser.id(jwt), contactId);
    }

    /** "I'm still here": cancels a waiting period. Signing in or using the app counts as a check-in too. */
    @PostMapping("/account/legacy/check-in")
    public LegacyService.PlanView checkIn(@AuthenticationPrincipal Jwt jwt) {
        return legacy.checkIn(CurrentUser.id(jwt));
    }

    public record ContactRequest(@NotBlank @Email String email, @Size(max = 100) List<UUID> vaultIds) {}

    public record VaultsRequest(@Size(max = 100) List<UUID> vaultIds) {}
}
