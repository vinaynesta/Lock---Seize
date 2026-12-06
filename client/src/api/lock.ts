import type { Kdf, NewBundle } from '@/lib/sealed';
import { decryptMemory, decryptReflection } from '@/lib/sealedDecrypt';

import { request, requestBytes, requestWithHeaders } from './client';
import type {
  AccountDeletion,
  Asset,
  AssistantScope,
  AssistantToken,
  Audience,
  CreatedAssistantToken,
  AssetDownload,
  AssetType,
  AssetVariant,
  DeletionRequest,
  DeviceApproval,
  DevicePlatform,
  IntegrityReport,
  KeyBundle,
  LegacyContact,
  LegacyPlan,
  Me,
  Member,
  MemberRole,
  Memory,
  MemoryInput,
  MemoryState,
  MemoryTimestamp,
  MfaChallenge,
  MfaSetup,
  MfaStatus,
  NotificationPreferences,
  Reflection,
  Relive,
  StorageUsage,
  TimelinePage,
  TokenResponse,
  UploadTicket,
  Vault,
  VaultEncryption,
  VaultExport,
  VaultKeyState,
  VaultType,
} from './types';

/** Typed wrappers over every Lock API endpoint the client uses. */
export const api = {
  // Auth
  /** `birthDate` (YYYY-MM-DD) is checked against the adults-only rule and never stored (roadmap 6.5). */
  register: (email: string, password: string, displayName: string, birthDate: string) =>
    request<TokenResponse>('POST', '/auth/register', { email, password, displayName, birthDate }),
  /** Returns a session, or an MFA challenge when two-step verification is on. */
  login: (email: string, password: string) =>
    request<TokenResponse | MfaChallenge>('POST', '/auth/login', { email, password }),
  loginMfa: (mfaToken: string, code: string) =>
    request<TokenResponse>('POST', '/auth/login/mfa', { mfaToken, code }),
  me: () => request<Me>('GET', '/auth/me'),
  logout: (refreshToken: string) => request<void>('POST', '/auth/logout', { refreshToken }),
  /** Always succeeds (202), whether or not the email has an account. */
  requestPasswordReset: (email: string) => request<void>('POST', '/auth/password-reset', { email }),
  confirmPasswordReset: (token: string, newPassword: string) =>
    request<void>('POST', '/auth/password-reset/confirm', { token, newPassword }),
  /** Signs out every other device and returns a new session for this one. */
  changePassword: (currentPassword: string, newPassword: string) =>
    request<TokenResponse>('POST', '/auth/change-password', { currentPassword, newPassword }),

  // Vaults
  vaults: () => request<Vault[]>('GET', '/vaults'),
  vault: (vaultId: string) => request<Vault>('GET', `/vaults/${vaultId}`),
  createVault: (type: VaultType, name: string, encryption: VaultEncryption = 'SERVER') =>
    request<Vault>('POST', '/vaults', { type, name, encryption }),
  members: (vaultId: string) => request<Member[]>('GET', `/vaults/${vaultId}/members`),
  invite: (vaultId: string, email: string, role: MemberRole = 'MEMBER') =>
    request<Member>('POST', `/vaults/${vaultId}/members`, { email, role }),
  changeRole: (vaultId: string, userId: string, role: MemberRole) =>
    request<Member>('PATCH', `/vaults/${vaultId}/members/${userId}`, { role }),
  removeMember: (vaultId: string, userId: string) =>
    request<void>('DELETE', `/vaults/${vaultId}/members/${userId}`),
  leaveVault: (vaultId: string) => request<void>('POST', `/vaults/${vaultId}/leave`),
  invitations: () => request<Member[]>('GET', '/invitations'),
  respondToInvitation: (vaultId: string, accept: boolean) =>
    request<Member>('POST', `/invitations/${vaultId}/${accept ? 'accept' : 'decline'}`),

  // Memories
  /** One timeline page. `nextCursor` is set when more memories exist; pass it back as `cursor`. */
  timeline: async (
    vaultId: string,
    params: { state?: MemoryState; limit?: number; cursor?: string } = {},
  ): Promise<TimelinePage> => {
    const q = new URLSearchParams();
    if (params.state) q.set('state', params.state);
    if (params.limit) q.set('limit', String(params.limit));
    if (params.cursor) q.set('cursor', params.cursor);
    const qs = q.toString();
    const { data, headers } = await requestWithHeaders<Memory[]>('GET', `/vaults/${vaultId}/memories${qs ? `?${qs}` : ''}`);
    return { memories: data.map(decryptMemory), nextCursor: headers.get('Next-Cursor') ?? undefined };
  },
  /** Every word must match; words of 3+ letters also match as prefixes. Newest first. */
  search: (vaultId: string, q: string) =>
    request<Memory[]>('GET', `/vaults/${vaultId}/search?q=${encodeURIComponent(q)}`),
  memory: async (memoryId: string) => decryptMemory(await request<Memory>('GET', `/memories/${memoryId}`)),
  createMemory: (vaultId: string, input: MemoryInput, idempotencyKey: string) =>
    request<Memory>('POST', `/vaults/${vaultId}/memories`, input, { 'Idempotency-Key': idempotencyKey }),
  updateDraft: (memoryId: string, input: MemoryInput) => request<Memory>('PATCH', `/memories/${memoryId}`, input),
  discardDraft: (memoryId: string) => request<void>('DELETE', `/memories/${memoryId}/draft`),
  lock: (memoryId: string) => request<Memory>('POST', `/memories/${memoryId}/lock`),
  /** Roadmap 7.4: widen-only once the memory has left DRAFT; server-side vaults only. */
  setAudience: async (memoryId: string, audience: Audience, userIds: string[] = []) =>
    decryptMemory(await request<Memory>('PUT', `/memories/${memoryId}/audience`, { audience, userIds })),

  // Legacy contacts (roadmap 7.3)
  legacyPlan: () => request<LegacyPlan>('GET', '/account/legacy'),
  addLegacyContact: (email: string, vaultIds: string[]) =>
    request<LegacyContact>('POST', '/account/legacy/contacts', { email, vaultIds }),
  updateLegacyContact: (contactId: string, vaultIds: string[]) =>
    request<LegacyContact>('PUT', `/account/legacy/contacts/${contactId}`, { vaultIds }),
  removeLegacyContact: (contactId: string) => request<void>('DELETE', `/account/legacy/contacts/${contactId}`),
  legacyCheckIn: () => request<LegacyPlan>('POST', '/account/legacy/check-in'),

  // Email verification (roadmap 9.1)
  verifyEmail: (token: string) => request<void>('POST', '/auth/verify-email', { token }),
  resendVerification: () => request<void>('POST', '/auth/verify-email/resend'),

  // Assistant tokens for MCP (roadmap 12.1)
  assistantTokens: () => request<AssistantToken[]>('GET', '/account/assistant-tokens'),
  createAssistantToken: (
    password: string,
    body: { name: string; scopes: AssistantScope[]; vaultIds: string[]; expiresInDays: number },
    mfaCode?: string,
  ) => request<CreatedAssistantToken>('POST', '/account/assistant-tokens', { password, ...body }, mfa(mfaCode)),
  revokeAssistantToken: (tokenId: string) => request<void>('DELETE', `/account/assistant-tokens/${tokenId}`),
  cancelLock: (memoryId: string) => request<Memory>('POST', `/memories/${memoryId}/lock/cancel`),
  archive: (memoryId: string, archived: boolean) =>
    request<Memory>('POST', `/memories/${memoryId}/${archived ? 'archive' : 'unarchive'}`),
  relive: async (memoryId: string) => {
    const r = await request<Relive>('GET', `/memories/${memoryId}/relive`);
    const vaultId = r.memory.vaultId;
    return {
      ...r,
      memory: decryptMemory(r.memory),
      samePeriod: r.samePeriod.map(decryptMemory),
      reflections: r.reflections.map((x) => decryptReflection(vaultId, r.memory.id, x)),
    };
  },
  onThisDay: async () => (await request<Memory[]>('GET', '/memories/on-this-day')).map(decryptMemory),
  reflections: (memoryId: string, vaultId?: string) =>
    request<Reflection[]>('GET', `/memories/${memoryId}/reflections`).then((rs) =>
      vaultId ? rs.map((r) => decryptReflection(vaultId, memoryId, r)) : rs,
    ),
  addReflection: (memoryId: string, body: string) =>
    request<Reflection>('POST', `/memories/${memoryId}/reflections`, { body }),
  integrity: (memoryId: string) => request<IntegrityReport>('GET', `/memories/${memoryId}/integrity`),
  /** Independent timestamps of the content hash (roadmap 6.2). */
  timestamps: (memoryId: string) => request<MemoryTimestamp[]>('GET', `/memories/${memoryId}/timestamps`),
  timestampProof: (memoryId: string, timestampId: string) =>
    requestBytes(`/memories/${memoryId}/timestamps/${timestampId}/proof`),
  requestDeletion: (memoryId: string, password: string, reason?: string, mfaCode?: string) =>
    request<DeletionRequest>('POST', `/memories/${memoryId}/deletion-request`, { password, reason }, mfa(mfaCode)),
  cancelDeletion: (memoryId: string) => request<DeletionRequest>('DELETE', `/memories/${memoryId}/deletion-request`),

  // Assets
  /** `id`: sealed vaults only; the device binds its encryption to an asset id it chose (review F6). */
  initiateUpload: (memoryId: string, type: AssetType, mimeType: string, sizeBytes: number, checksumSha256: string, id?: string) =>
    request<UploadTicket>('POST', `/memories/${memoryId}/assets/upload`, { id, type, mimeType, sizeBytes, checksumSha256 }),
  completeUpload: (assetId: string) => request<Asset>('POST', `/assets/${assetId}/complete`),
  /** With a variant, returns that derivative when it exists and the original otherwise. */
  downloadUrl: (assetId: string, variant?: AssetVariant) =>
    request<AssetDownload>('GET', `/assets/${assetId}/download${variant ? `?variant=${variant.toLowerCase()}` : ''}`),
  removeAsset: (assetId: string) => request<void>('DELETE', `/assets/${assetId}`),

  // ZIP exports (manifest + original media)
  requestExport: (vaultId: string, mfaCode?: string) =>
    request<VaultExport>('POST', `/vaults/${vaultId}/exports`, undefined, mfa(mfaCode)),
  exports: (vaultId: string) => request<VaultExport[]>('GET', `/vaults/${vaultId}/exports`),
  exportDownloadUrl: (exportId: string) => request<{ url: string }>('GET', `/exports/${exportId}/download`),

  // Push notifications
  registerDevice: (pushToken: string, platform: DevicePlatform) =>
    request<unknown>('POST', '/devices', { pushToken, platform }),
  unregisterDevice: (pushToken: string) => request<void>('DELETE', '/devices', { pushToken }),
  notificationPreferences: () => request<NotificationPreferences>('GET', '/notification-preferences'),
  updateNotificationPreferences: (changes: Partial<NotificationPreferences>) =>
    request<NotificationPreferences>('PATCH', '/notification-preferences', changes),

  // Account deletion (30-day grace period, cancellable)
  requestAccountDeletion: (password: string, mfaCode?: string) =>
    request<AccountDeletion>('POST', '/account/deletion-request', { password }, mfa(mfaCode)),
  accountDeletion: () => request<AccountDeletion>('GET', '/account/deletion-request'),
  cancelAccountDeletion: () => request<AccountDeletion>('DELETE', '/account/deletion-request'),

  /** Bytes of original media used against the plan's quota. */
  storage: () => request<StorageUsage>('GET', '/account/storage'),

  // Two-step verification (TOTP)
  mfaStatus: () => request<MfaStatus>('GET', '/account/mfa'),
  mfaSetup: () => request<MfaSetup>('POST', '/account/mfa/setup'),
  mfaConfirm: (code: string) => request<{ recoveryCodes: string[] }>('POST', '/account/mfa/confirm', { code }),
  mfaRegenerateRecoveryCodes: (code: string) =>
    request<{ recoveryCodes: string[] }>('POST', '/account/mfa/recovery-codes', { code }),
  mfaDisable: (code: string) => request<void>('POST', '/account/mfa/disable', { code }),

  // Sealed Vaults (end-to-end encryption, roadmap 3.6). Bodies are built in lib/sealedVault.ts.
  keyBundle: () => request<KeyBundle>('GET', '/account/key-bundle'),
  /** Roadmap 6.1: publish this account's ML-KEM-768 key (once) for a bundle made before format v4. */
  publishPqKey: (pqPublicKey: string) => request<KeyBundle>('PUT', '/account/key-bundle/pq-public-key', { pqPublicKey }),
  createKeyBundle: (password: string, bundle: NewBundle, mfaCode?: string) =>
    request<KeyBundle>('POST', '/account/key-bundle', { password, ...bundle }, mfa(mfaCode)),
  changeKeyPassphrase: (password: string, wrap: { wrappedByPassphrase: string; passphraseKdf: Kdf }, mfaCode?: string) =>
    request<KeyBundle>('PUT', '/account/key-bundle/passphrase', { password, ...wrap }, mfa(mfaCode)),
  vaultKeys: (vaultId: string) => request<VaultKeyState>('GET', `/vaults/${vaultId}/keys`),
  addVaultKeys: (vaultId: string, version: number, keys: Record<string, string>) =>
    request<VaultKeyState>('POST', `/vaults/${vaultId}/keys/${version}`, { keys }),
  createSealedMemory: (vaultId: string, body: unknown, idempotencyKey: string) =>
    request<Memory>('POST', `/vaults/${vaultId}/memories`, body, { 'Idempotency-Key': idempotencyKey }),
  updateSealedDraft: (memoryId: string, body: unknown) => request<Memory>('PATCH', `/memories/${memoryId}`, body),
  addSealedReflection: (memoryId: string, body: { id: string; keyVersion: number; sealedBody: string }) =>
    request<Reflection>('POST', `/memories/${memoryId}/reflections`, body),
  sealedThumbnail: (assetId: string, sizeBytes: number, checksumSha256: string) =>
    request<UploadTicket>('POST', `/assets/${assetId}/sealed-thumbnail`, { sizeBytes, checksumSha256 }),
  sealedThumbnailComplete: (assetId: string, width: number, height: number) =>
    request<void>('POST', `/assets/${assetId}/sealed-thumbnail/complete`, { width, height }),
  searchSealed: async (vaultId: string, words: string[][]) =>
    (await request<Memory[]>('POST', `/vaults/${vaultId}/search`, { words })).map(decryptMemory),
  /** Ids of the caller's own sealed memories that have no device-computed search tokens yet. */
  unindexedSealed: (vaultId: string, limit = 100) =>
    request<string[]>('GET', `/vaults/${vaultId}/search/unindexed?limit=${limit}`),
  replaceSearchTokens: (memoryId: string, tokens: string[]) =>
    request<void>('PUT', `/memories/${memoryId}/search-tokens`, { tokens }),

  // Device approval for Sealed Vault keys (roadmap 3.6e)
  requestDeviceApproval: (requestKey: string, deviceName?: string) =>
    request<DeviceApproval>('POST', '/account/device-approvals', { requestKey, deviceName }),
  deviceApprovals: () => request<DeviceApproval[]>('GET', '/account/device-approvals'),
  approveDevice: (id: string, sealedSecret: string) =>
    request<DeviceApproval>('POST', `/account/device-approvals/${id}/approve`, { sealedSecret }),
  /** Resolves to the sealed key once approved, or null while still waiting (202). */
  collectDeviceApproval: async (id: string) =>
    (await request<{ sealedSecret: string } | undefined>('POST', `/account/device-approvals/${id}/collect`))?.sealedSecret ?? null,
  cancelDeviceApproval: (id: string) => request<void>('DELETE', `/account/device-approvals/${id}`),
};

/** Sensitive calls carry the current authenticator code in a header once two-step verification is on. */
function mfa(code?: string): Record<string, string> {
  return code ? { 'X-MFA-Code': code.trim() } : {};
}
