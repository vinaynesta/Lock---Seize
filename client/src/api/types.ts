// Mirrors the backend's response records (backend/src/main/java/app/lock/**/…Controller.java).

export type VaultType = 'PERSONAL' | 'SHARED';
export type VaultState = 'ACTIVE' | 'DORMANT';
/** SEALED: end-to-end encrypted (roadmap 3.6). The server only ever has ciphertext. */
export type VaultEncryption = 'SERVER' | 'SEALED';
/** MEMBER is shown as "Contributor" (adds memories); VIEWER reads and reflects only (roadmap 7.4). */
export type MemberRole = 'OWNER' | 'MEMBER' | 'VIEWER';
/** Who can see a memory (roadmap 7.4): everyone in the vault, or selected members plus its creator. */
export type Audience = 'EVERYONE' | 'SELECTED';
export type MemberStatus = 'INVITED' | 'ACTIVE' | 'DECLINED' | 'REMOVED' | 'LEFT';
export type MemoryState = 'DRAFT' | 'SEALING' | 'LOCKED' | 'ARCHIVED';
export type AssetType = 'PHOTO' | 'VIDEO' | 'AUDIO';
export type UploadStatus =
  | 'INITIATED'
  | 'PENDING_SCAN'
  | 'VERIFIED'
  | 'VERIFICATION_FAILED'
  | 'REJECTED'
  | 'ATTACHED'
  | 'EXPIRED';
/**
 * Renditions: THUMB (256 px) and PREVIEW (1024 px) JPEGs of a photo or a video still, and PLAYBACK,
 * an H.264/AAC MP4 of a video or audio file that plays on every device.
 */
export type AssetVariant = 'THUMB' | 'PREVIEW' | 'PLAYBACK';
export type ExportStatus = 'QUEUED' | 'READY' | 'FAILED' | 'EXPIRED';
export type DevicePlatform = 'IOS' | 'ANDROID' | 'WEB';
/** DELETION_REMINDER is a safety feature and cannot be turned off. */
export type NotificationCategory =
  | 'MEMORY_LOCKED'
  | 'CAPSULE_REVEALED'
  | 'ON_THIS_DAY'
  | 'VAULT_INVITATION'
  | 'ASSET_REJECTED'
  | 'EXPORT_READY'
  | 'DELETION_REMINDER';
export type NotificationPreferences = Record<NotificationCategory, boolean>;

export interface TokenResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
}

/** Login answer when two-step verification is on: no session yet, send a code with this token. */
export interface MfaChallenge {
  mfaRequired: true;
  mfaToken: string;
  mfaTokenExpiresAt: string;
}

export interface StorageUsage {
  plan: string;
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
}

export interface MfaStatus {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
}

export interface MfaSetup {
  secret: string;
  otpauthUri: string;
}

export interface Me {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  /** Roadmap 9.1. Missing on servers older than V28; treat that as confirmed. */
  emailVerified?: boolean;
}

export interface Vault {
  id: string;
  type: VaultType;
  name: string;
  ownerId: string;
  state: VaultState;
  encryption: VaultEncryption;
  keyVersion: number;
  createdAt: string;
}

/** Sealed Vault key bundle: public key plus the secret key wrapped twice. Opaque to the server. */
export interface KeyBundle {
  publicKey: string;
  fingerprint: string;
  wrappedByPassphrase: string;
  passphraseKdf: import('@/lib/sealed').Kdf;
  wrappedByRecovery: string;
  recoveryKdf: import('@/lib/sealed').Kdf;
  /** ML-KEM-768 public key (roadmap 6.1); null on bundles made before format v4 until a device publishes it. */
  pqPublicKey?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A new device waiting to be approved by an unlocked one (roadmap 3.6e). */
export interface DeviceApproval {
  id: string;
  requestKey: string;
  fingerprint: string;
  deviceName: string | null;
  approved: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface VaultKeyState {
  vaultId: string;
  currentVersion: number;
  /** `wrappedByPublicKey`: the wrapper's key when the copy was stored (format-2 copies are verified with it). */
  myKeys: { keyVersion: number; wrappedKey: string; wrappedBy: string; wrappedByPublicKey: string | null; createdAt: string }[];
  members: { userId: string; publicKey: string; fingerprint: string; pqPublicKey?: string | null }[];
  /** Active members who don't have the current version yet. */
  missingCurrent: string[];
}

/** Sealed vault content as stored: base64 AES-GCM under vault key `keyVersion`. */
export interface EncryptedFields {
  keyVersion: number;
  title: string;
  thought: string | null;
  feeling: string | null;
  location: string | null;
  /** Encrypted "lat,lng" (roadmap 5.1). */
  coordinates?: string | null;
}

/** An independent timestamp of a locked memory's content hash (roadmap 6.2). */
export interface MemoryTimestamp {
  id: string;
  kind: 'OTS' | 'RFC3161';
  provider: string;
  /** PENDING: not stamped yet · STAMPED: OpenTimestamps waiting for Bitcoin · COMPLETE · FAILED. */
  status: 'PENDING' | 'STAMPED' | 'COMPLETE' | 'FAILED';
  createdAt: string;
  updatedAt: string;
}

/** A memory's map position, WGS 84 degrees (roadmap 5.1). */
export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface Member {
  vaultId: string;
  userId: string;
  role: MemberRole;
  status: MemberStatus;
  invitedAt: string | null;
  joinedAt: string | null;
  /** Set on the member list. A deleted account shows as "Former member". */
  displayName: string | null;
}

export interface Asset {
  id: string;
  type: AssetType;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  uploadStatus: UploadStatus;
  createdAt: string;
  /** Derivatives that exist; empty means only the original is available. */
  variants: AssetVariant[];
}

export interface AssetDownload {
  url: string;
  /** The derivative served, or null for the original. */
  variant: AssetVariant | null;
}

export interface VaultExport {
  id: string;
  vaultId: string;
  status: ExportStatus;
  sizeBytes: number | null;
  memoryCount: number | null;
  assetCount: number | null;
  error: string | null;
  requestedAt: string;
  completedAt: string | null;
  expiresAt: string | null;
}

export interface AccountDeletion {
  id: string;
  status: 'PENDING' | 'CANCELLED' | 'COMPLETED';
  requestedAt: string;
  executeAfter: string;
}

export interface Memory {
  id: string;
  vaultId: string;
  createdBy: string;
  state: MemoryState;
  title: string | null;
  thought: string | null;
  feeling: string | null;
  location: string | null;
  /** Map position; null when not pinned (or, in a sealed vault, until decrypted on the device). */
  coordinates?: Coordinates | null;
  occurredAt: string;
  revealAt: string | null;
  sealedCapsule: boolean;
  sealingUntil: string | null;
  lockedAt: string | null;
  contentHash: string | null;
  createdAt: string;
  assets: Asset[];
  /** Set in sealed vaults (the plaintext fields are then null until decrypted on the device). */
  encrypted?: EncryptedFields | null;
  /** Roadmap 7.4. Missing on responses from servers older than V25. */
  audience?: Audience;
  audienceUserIds?: string[];
}

export interface MemoryInput {
  title: string;
  thought?: string | null;
  feeling?: string | null;
  location?: string | null;
  occurredAt?: string | null;
  revealAt?: string | null;
  coordinates?: Coordinates | null;
}

export interface Reflection {
  id: string;
  authorId: string;
  body: string | null;
  createdAt: string;
  /** Sealed vaults: the body encrypted under vault key `keyVersion`, decrypted on the device. */
  keyVersion?: number | null;
  sealedBody?: string | null;
}

export interface Relive {
  memory: Memory;
  daysSinceLocked: number;
  reflections: Reflection[];
  samePeriod: Memory[];
}

export interface IntegrityReport {
  memoryId: string;
  state: MemoryState;
  intact: boolean;
  sealedHash: string;
  currentHash: string;
  lockedAt: string | null;
  daysPreserved: number;
  assetsChecked: number;
  assetFailures: string[];
}

export interface DeletionRequest {
  id: string;
  memoryId: string;
  status: 'PENDING' | 'CANCELLED' | 'COMPLETED';
  requestedAt: string;
  executeAfter: string;
}

export interface UploadTicket {
  assetId: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
}

/** RFC 9457 problem body; `code` is Lock's stable error code. */
export interface Problem {
  status: number;
  detail?: string;
  code?: string;
}

export interface TimelinePage {
  memories: Memory[];
  /** Opaque; pass back as `cursor` to load the next page. Undefined on the last page. */
  nextCursor?: string;
}

/** Legacy contacts (roadmap 7.3). */
export type LegacyState = 'ACTIVE' | 'WAITING' | 'RELEASED';

export interface LegacyContact {
  id: string;
  userId: string;
  displayName: string | null;
  vaultIds: string[];
  createdAt: string;
}

export interface LegacyNamedBy {
  ownerId: string;
  displayName: string | null;
  state: LegacyState;
  releasedAt: string | null;
}

export interface LegacyPlan {
  state: LegacyState;
  lastActivityAt: string;
  /** When the waiting period would start if there's no activity before then (null without contacts). */
  waitingStartsAt: string | null;
  waitingUntil: string | null;
  releasedAt: string | null;
  maxContacts: number;
  /** ISO 8601 durations, e.g. "PT720H". */
  checkInInterval: string;
  missedCheckIns: number;
  waitingPeriod: string;
  contacts: LegacyContact[];
  namedBy: LegacyNamedBy[];
}

/** Assistant tokens for AI assistants through MCP (roadmap 12.1). */
export type AssistantScope =
  | 'lock.vaults.read'
  | 'lock.memories.read'
  | 'lock.location.read'
  | 'lock.media.read'
  | 'lock.drafts.write'
  | 'lock.reflections.write';

export interface AssistantToken {
  id: string;
  name: string;
  scopes: AssistantScope[];
  vaultIds: string[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CreatedAssistantToken {
  /** Shown once; Lock keeps only a hash. */
  token: string;
  details: AssistantToken;
}
