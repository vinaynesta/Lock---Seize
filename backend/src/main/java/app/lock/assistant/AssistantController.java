package app.lock.assistant;

import app.lock.audit.AuditEventType;
import app.lock.audit.AuditService;
import app.lock.common.ApiException;
import app.lock.identity.IdentityService;
import app.lock.media.MediaService;
import app.lock.memory.AssetDerivative;
import app.lock.memory.AssetDerivativeRepository;
import app.lock.memory.Memory;
import app.lock.memory.MemoryAsset;
import app.lock.memory.MemoryAssetRepository;
import app.lock.memory.MemoryService;
import app.lock.memory.MemoryState;
import app.lock.memory.MemoryView;
import app.lock.memory.TimelineCursor;
import app.lock.quota.QuotaService;
import app.lock.vault.Vault;
import app.lock.vault.VaultService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The assistant API (roadmap 12.1–12.2, docs/mcp-integration.md §4), called by the Lock MCP server
 * with an assistant token. Every call checks the token's scope and vault allowlist first, then goes
 * through the same services as the app, so membership, draft privacy, the audience (7.4), viewer limits
 * and the immutability of locked memories all apply unchanged. Responses are trimmed for assistants:
 * no ciphertext, no presigned originals, map pins only with {@code lock.location.read}.
 *
 * <p>Deliberately absent: locking, deletion, exports, members and roles, audiences, legacy contacts,
 * sealed vaults and anything to do with account security.
 */
@RestController
@RequestMapping("/assistant/v1")
public class AssistantController {

    static final int MAX_PAGE = 50;

    private final VaultService vaults;
    private final MemoryService memories;
    private final MemoryAssetRepository assets;
    private final AssetDerivativeRepository derivatives;
    private final MediaService media;
    private final IdentityService identity;
    private final QuotaService quotas;
    private final AuditService audit;

    public AssistantController(VaultService vaults, MemoryService memories, MemoryAssetRepository assets,
                               AssetDerivativeRepository derivatives, MediaService media, IdentityService identity,
                               QuotaService quotas, AuditService audit) {
        this.vaults = vaults;
        this.memories = memories;
        this.assets = assets;
        this.derivatives = derivatives;
        this.media = media;
        this.identity = identity;
        this.quotas = quotas;
        this.audit = audit;
    }

    // ---- Views ---------------------------------------------------------------------------------

    public record VaultSummary(UUID id, String name, Vault.Type type, String role) {}

    public record MemorySummary(UUID id, UUID vaultId, String title, Instant occurredAt, MemoryState state, String feeling,
                                String author, boolean writtenByYou, boolean sealedCapsule, Instant revealAt, boolean hasPhoto) {}

    public record Photo(UUID id, String mimeType, boolean previewAvailable) {}

    /** {@code coordinates} only with lock.location.read; {@code photos} only with lock.media.read. */
    public record MemoryDetail(UUID id, UUID vaultId, String title, String thought, String feeling, String location,
                               MemoryView.Coordinates coordinates, Instant occurredAt, MemoryState state, Instant lockedAt,
                               boolean sealedCapsule, Instant revealAt, String author, boolean writtenByYou,
                               List<Photo> photos, int audioCount, int videoCount) {}

    public record Page(List<MemorySummary> memories, String nextCursor) {}

    public record ReflectionView(UUID id, String author, boolean writtenByYou, String body, Instant createdAt) {}

    public record PreviewUrl(String url, String mimeType, Instant expiresHint) {}

    public record Storage(String plan, long usedBytes, long limitBytes, long remainingBytes) {}

    // ---- Reads ---------------------------------------------------------------------------------

    public record TokenInfo(List<String> scopes, Set<UUID> vaultIds) {}

    /** What this token may do, so the MCP server can refuse early instead of after asking the member. */
    @GetMapping("/me")
    public TokenInfo me(@AuthenticationPrincipal AssistantPrincipal me) {
        return new TokenInfo(me.scopes().stream().map(AssistantScope::value).sorted().toList(), me.vaultIds());
    }

    @GetMapping("/vaults")
    public List<VaultSummary> vaults(@AuthenticationPrincipal AssistantPrincipal me) {
        me.require(AssistantScope.VAULTS_READ);
        return vaults.listForUser(me.userId()).stream()
                .filter(v -> me.vaultIds().contains(v.getId()) && v.getEncryption() == Vault.Encryption.SERVER)
                .map(v -> new VaultSummary(v.getId(), v.getName(), v.getType(), role(vaults.requireMember(v.getId(), me.userId()).role())))
                .toList();
    }

    @GetMapping("/vaults/{vaultId}/memories")
    public Page timeline(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID vaultId,
                         @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to,
                         @RequestParam(required = false) MemoryState state, @RequestParam(required = false) String cursor,
                         @RequestParam(defaultValue = "20") int limit) {
        me.require(AssistantScope.MEMORIES_READ);
        me.requireVault(vaultId);
        MemoryService.TimelinePage page = memories.timeline(vaultId, me.userId(), from, to, state,
                cursor == null || cursor.isBlank() ? null : TimelineCursor.decode(cursor), Math.clamp(limit, 1, MAX_PAGE));
        return new Page(summaries(me, page.memories()), page.next() == null ? null : page.next().encode());
    }

    @GetMapping("/vaults/{vaultId}/search")
    public List<MemorySummary> search(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID vaultId,
                                      @RequestParam("q") @Size(max = 200) String query, @RequestParam(defaultValue = "20") int limit) {
        me.require(AssistantScope.MEMORIES_READ);
        me.requireVault(vaultId);
        return summaries(me, memories.search(vaultId, me.userId(), query, Math.clamp(limit, 1, MAX_PAGE)));
    }

    @GetMapping("/on-this-day")
    public List<MemorySummary> onThisDay(@AuthenticationPrincipal AssistantPrincipal me) {
        me.require(AssistantScope.MEMORIES_READ);
        return summaries(me, memories.onThisDay(me.userId()).stream().filter(m -> me.vaultIds().contains(m.vaultId())).toList());
    }

    @GetMapping("/memories/{memoryId}")
    public MemoryDetail memory(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID memoryId) {
        me.require(AssistantScope.MEMORIES_READ);
        MemoryView m = readable(me, memoryId);
        Map<UUID, String> names = identity.displayNames(List.of(m.createdBy()));
        List<Photo> photos = List.of();
        if (me.has(AssistantScope.MEDIA_READ) && !m.sealedCapsule()) {
            photos = m.assets().stream()
                    .filter(a -> a.type() == MemoryAsset.Type.PHOTO && usable(a.uploadStatus()))
                    .map(a -> new Photo(a.id(), a.mimeType(), a.variants().contains(AssetDerivative.Variant.PREVIEW)))
                    .toList();
        }
        int audio = (int) m.assets().stream().filter(a -> a.type() == MemoryAsset.Type.AUDIO).count();
        int video = (int) m.assets().stream().filter(a -> a.type() == MemoryAsset.Type.VIDEO).count();
        return new MemoryDetail(m.id(), m.vaultId(), m.title(), m.thought(), m.feeling(), m.location(),
                me.has(AssistantScope.LOCATION_READ) ? m.coordinates() : null, m.occurredAt(), m.state(), m.lockedAt(),
                m.sealedCapsule(), m.revealAt(), names.get(m.createdBy()), m.createdBy().equals(me.userId()), photos, audio, video);
    }

    @GetMapping("/memories/{memoryId}/reflections")
    public List<ReflectionView> reflections(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID memoryId) {
        me.require(AssistantScope.MEMORIES_READ);
        readable(me, memoryId);
        List<MemoryService.ReflectionView> all = memories.listReflections(memoryId, me.userId());
        Map<UUID, String> names = identity.displayNames(all.stream().map(MemoryService.ReflectionView::authorId).toList());
        return all.stream()
                .map(r -> new ReflectionView(r.id(), names.get(r.authorId()), r.authorId().equals(me.userId()), r.body(), r.createdAt()))
                .toList();
    }

    @GetMapping("/memories/{memoryId}/integrity")
    public MemoryService.IntegrityReport integrity(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID memoryId) {
        me.require(AssistantScope.MEMORIES_READ);
        readable(me, memoryId);
        return memories.verifyIntegrity(memoryId, me.userId());
    }

    /** A short-lived URL to a photo's 1024 px PREVIEW, never the original (lock.media.read). */
    @GetMapping("/photos/{assetId}/preview")
    public PreviewUrl photoPreview(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID assetId) {
        me.require(AssistantScope.MEDIA_READ);
        MemoryAsset asset = assets.findById(assetId).orElseThrow(() -> ApiException.notFound("Photo"));
        readable(me, asset.getMemoryId());
        boolean hasPreview = derivatives.findByAssetIdIn(List.of(assetId)).stream()
                .anyMatch(d -> d.getVariant() == AssetDerivative.Variant.PREVIEW);
        if (asset.getAssetType() != MemoryAsset.Type.PHOTO || !hasPreview) {
            throw ApiException.notFound("Photo preview");
        }
        MediaService.Download d = media.downloadUrl(assetId, me.userId(), AssetDerivative.Variant.PREVIEW);
        return new PreviewUrl(d.url().toString(), "image/jpeg", Instant.now().plusSeconds(600));
    }

    @GetMapping("/storage")
    public Storage storage(@AuthenticationPrincipal AssistantPrincipal me) {
        me.require(AssistantScope.VAULTS_READ);
        QuotaService.Usage u = quotas.usage(me.userId());
        return new Storage(u.plan(), u.usedBytes(), u.limitBytes(), u.remainingBytes());
    }

    // ---- Writes (12.2) -------------------------------------------------------------------------

    /** A draft only its author can see. The member reviews and locks it in the app; assistants never lock. */
    @Transactional // the write and its ASSISTANT_ACCESS audit record commit together
    @PostMapping("/vaults/{vaultId}/drafts")
    @ResponseStatus(HttpStatus.CREATED)
    public MemoryDetail createDraft(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID vaultId,
                                    @Valid @RequestBody DraftRequest req) {
        me.require(AssistantScope.DRAFTS_WRITE);
        me.requireVault(vaultId);
        if (req.title() == null || req.title().isBlank()) {
            throw ApiException.badRequest("VALIDATION_FAILED", "title is required");
        }
        MemoryView created = memories.create(vaultId, me.userId(),
                new MemoryService.Content(req.title(), req.thought(), req.feeling(), req.location(), req.occurredAt(), null), null);
        accessed(me, "create_draft", vaultId, created.id());
        return memory(me, created.id());
    }

    /** Fields left out keep their current value. Only the member's own drafts; the API refuses anything locked. */
    @Transactional // the write and its ASSISTANT_ACCESS audit record commit together
    @PatchMapping("/drafts/{memoryId}")
    public MemoryDetail updateDraft(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID memoryId,
                                    @Valid @RequestBody DraftRequest req) {
        me.require(AssistantScope.DRAFTS_WRITE);
        MemoryView m = readable(me, memoryId);
        if (m.state() != MemoryState.DRAFT || !m.createdBy().equals(me.userId())) {
            throw ApiException.conflict("MEMORY_IMMUTABLE", "Assistants can only edit your own drafts");
        }
        memories.updateDraft(memoryId, me.userId(), new MemoryService.Content(
                req.title() != null ? req.title() : m.title(),
                req.thought() != null ? req.thought() : m.thought(),
                req.feeling() != null ? req.feeling() : m.feeling(),
                req.location() != null ? req.location() : m.location(),
                req.occurredAt() != null ? req.occurredAt() : m.occurredAt(),
                m.revealAt(), null, m.coordinates()));
        accessed(me, "update_draft", m.vaultId(), memoryId);
        return memory(me, memoryId);
    }

    /**
     * Reflections are permanent (append-only). The MCP server sends {@code confirmed: true} only after
     * the member approved this exact text; anything else is refused.
     */
    @Transactional // the write and its ASSISTANT_ACCESS audit record commit together
    @PostMapping("/memories/{memoryId}/reflections")
    @ResponseStatus(HttpStatus.CREATED)
    public ReflectionView addReflection(@AuthenticationPrincipal AssistantPrincipal me, @PathVariable UUID memoryId,
                                        @Valid @RequestBody ReflectionRequest req) {
        me.require(AssistantScope.REFLECTIONS_WRITE);
        if (!Boolean.TRUE.equals(req.confirmed())) {
            throw ApiException.badRequest("CONFIRMATION_REQUIRED", "Reflections are permanent: the member must confirm the text first");
        }
        MemoryView m = readable(me, memoryId);
        MemoryService.ReflectionView r = memories.addReflection(memoryId, me.userId(), req.body());
        accessed(me, "add_reflection", m.vaultId(), memoryId);
        return new ReflectionView(r.id(), identity.displayNames(List.of(me.userId())).get(me.userId()), true, r.body(), r.createdAt());
    }

    public record DraftRequest(@Size(max = 200) String title, @Size(max = 20_000) String thought, @Size(max = 200) String feeling,
                               @Size(max = 300) String location, Instant occurredAt) {}

    public record ReflectionRequest(@NotBlank @Size(max = 10_000) String body, Boolean confirmed) {}

    // ---- Helpers -------------------------------------------------------------------------------

    /** Allowlist first (outside it a memory doesn't exist), then the app's own read rules. */
    private MemoryView readable(AssistantPrincipal me, UUID memoryId) {
        Memory memory = memories.load(memoryId);
        me.requireVault(memory.getVaultId());
        return memories.get(memoryId, me.userId());
    }

    private List<MemorySummary> summaries(AssistantPrincipal me, Collection<MemoryView> views) {
        Set<UUID> authors = new HashSet<>();
        views.forEach(v -> authors.add(v.createdBy()));
        Map<UUID, String> names = identity.displayNames(authors);
        return views.stream()
                .filter(v -> v.encrypted() == null) // never ciphertext
                .map(v -> new MemorySummary(v.id(), v.vaultId(), v.title(), v.occurredAt(), v.state(), v.feeling(),
                        names.get(v.createdBy()), v.createdBy().equals(me.userId()), v.sealedCapsule(), v.revealAt(),
                        v.assets().stream().anyMatch(a -> a.type() == MemoryAsset.Type.PHOTO)))
                .toList();
    }

    private void accessed(AssistantPrincipal me, String tool, UUID vaultId, UUID memoryId) {
        audit.record(AuditEventType.ASSISTANT_ACCESS, me.userId(), vaultId, memoryId,
                Map.of("tool", tool, "token", me.tokenId().toString()));
    }

    private static boolean usable(MemoryAsset.UploadStatus s) {
        return s == MemoryAsset.UploadStatus.VERIFIED || s == MemoryAsset.UploadStatus.ATTACHED;
    }

    private static String role(app.lock.vault.VaultMember.Role role) {
        return switch (role) {
            case OWNER -> "owner";
            case MEMBER -> "contributor";
            case VIEWER -> "viewer";
        };
    }
}
