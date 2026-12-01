/**
 * End-to-end encryption for Sealed Vaults (roadmap 3.6, pieces 1-3; docs/sealed-vault-design.md §3,
 * decisions §24). Everything here runs on the device; the server only ever receives the outputs.
 *
 *   user secret key (X25519, random)
 *     ├─ wrapped by Argon2id(passphrase)              → server, opaque
 *     └─ wrapped by HKDF(BIP-39 recovery phrase)      → server, opaque
 *   vault data key (AES-256, random, one per key version)
 *     └─ wrapped to each member's public key, authenticated by the wrapping member's key
 *        (X25519 ephemeral + static ECDH + HKDF-SHA256 + AES-256-GCM; format v2, security review F2)
 *   content: AES-256-GCM(content subkey, AAD = "<recordId>:<field>"); subkeys are HKDF(vault key)
 *            per purpose (content, media, search: format v3, security review I4)
 *
 * Audited primitives only (@noble/curves, @noble/hashes, @noble/ciphers, @scure/bip39); no custom crypto.
 * Byte layouts are checked by the server (backend crypto/E2eFormats.java); keep both in step.
 */
import './cryptoRandom'; // must stay first: noble reads globalThis.crypto on load
import { gcm } from '@noble/ciphers/aes';
import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { randomBytes } from '@noble/hashes/utils';
import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';

import { ml_kem768 } from '@noble/post-quantum/ml-kem';

import { argon2id, JS_ARGON2, preferredArgon2 } from './argon2';

export const FORMAT_V1 = 1;
const NONCE = 12;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The JS-engine cost (OWASP's floor, 19 MiB, 2 passes). Where native Argon2 runs, new passphrases use
 * 64 MiB / 3 passes instead (argon2.ts, review F9). The server rejects anything weaker than the floor.
 */
export const DEFAULT_ARGON2 = JS_ARGON2;

export interface Argon2Kdf {
  alg: 'argon2id';
  salt: string;
  m: number;
  t: number;
  p: number;
}
export interface HkdfKdf {
  alg: 'hkdf-sha256';
  salt: string;
}
export type Kdf = Argon2Kdf | HkdfKdf;

export class SealedError extends Error {}

// ---- Encoding -----------------------------------------------------------------------------------

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(value: string): Uint8Array {
  const s = atob(value);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

// ---- Piece 1: key pair, passphrase and recovery phrase ---------------------------------------------

export interface KeyPair {
  secretKey: Uint8Array;
  publicKey: Uint8Array;
}

export function generateKeyPair(): KeyPair {
  const secretKey = x25519.utils.randomSecretKey();
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) };
}

/** 24 words (256 bits). The only way back in if the passphrase is forgotten and no device has the key. */
export function generateRecoveryPhrase(): string {
  return entropyToMnemonic(randomBytes(32), wordlist);
}

export function normalizePhrase(phrase: string): string {
  return phrase.trim().toLowerCase().split(/\s+/).join(' ');
}

export function isValidRecoveryPhrase(phrase: string): boolean {
  const normalized = normalizePhrase(phrase);
  return normalized.split(' ').length === 24 && validateMnemonic(normalized, wordlist);
}

/** The range the server accepts (E2eFormats); anything else is refused rather than run (review I1). */
const ARGON2_LIMITS = { mMin: 19_456, mMax: 262_144, tMin: 2, tMax: 10, pMax: 4 };

async function deriveFromPassphrase(passphrase: string, kdf: Argon2Kdf): Promise<Uint8Array> {
  const L = ARGON2_LIMITS;
  if (kdf.m < L.mMin || kdf.m > L.mMax || kdf.t < L.tMin || kdf.t > L.tMax || kdf.p < 1 || kdf.p > L.pMax) {
    throw new SealedError('Unsupported key format');
  }
  // Native libsodium when this build has it (self-tested against the JS engine), else JS (review F9).
  return argon2id(encoder.encode(passphrase.normalize('NFKC')), fromBase64(kdf.salt), { m: kdf.m, t: kdf.t, p: kdf.p });
}

/** The phrase already carries 256 bits of entropy, so HKDF suffices: no stretching needed. */
function deriveFromPhrase(phrase: string, kdf: HkdfKdf): Uint8Array {
  if (!isValidRecoveryPhrase(phrase)) throw new SealedError('That recovery phrase is not valid. Check each word.');
  const entropy = mnemonicToEntropy(normalizePhrase(phrase), wordlist);
  return hkdf(sha256, entropy, fromBase64(kdf.salt), 'lock:recovery-wrap:v1', 32);
}

/** 64 MiB / 3 passes where native Argon2 runs, else the OWASP floor (review F9). */
async function newArgon2Kdf(): Promise<Argon2Kdf> {
  return { alg: 'argon2id', salt: toBase64(randomBytes(16)), ...(await preferredArgon2()) };
}

function newHkdfKdf(): HkdfKdf {
  return { alg: 'hkdf-sha256', salt: toBase64(randomBytes(16)) };
}

/** {@code 0x01 || nonce || AES-GCM(secretKey)}, AAD binds it to its purpose. */
function wrapSecret(wrappingKey: Uint8Array, secretKey: Uint8Array, purpose: string): Uint8Array {
  const nonce = randomBytes(NONCE);
  const ct = gcm(wrappingKey, nonce, encoder.encode(`lock:secret-key:${purpose}:v1`)).encrypt(secretKey);
  return concat(Uint8Array.of(FORMAT_V1), nonce, ct);
}

function unwrapSecret(wrappingKey: Uint8Array, blob: Uint8Array, purpose: string, failure: string): Uint8Array {
  if (blob.length !== 61 || blob[0] !== FORMAT_V1) throw new SealedError('Unsupported key format');
  try {
    return gcm(wrappingKey, blob.subarray(1, 1 + NONCE), encoder.encode(`lock:secret-key:${purpose}:v1`)).decrypt(
      blob.subarray(1 + NONCE),
    );
  } catch {
    throw new SealedError(failure);
  }
}

export interface NewBundle {
  publicKey: string;
  wrappedByPassphrase: string;
  passphraseKdf: Argon2Kdf;
  wrappedByRecovery: string;
  recoveryKdf: HkdfKdf;
  /** ML-KEM-768 public key, derived from the secret key (format v4, roadmap 6.1). */
  pqPublicKey: string;
}

/** Everything the server stores for a new user; the key pair itself stays on this device. */
export async function createBundle(passphrase: string, recoveryPhrase: string, pair = generateKeyPair()) {
  const passphraseKdf = await newArgon2Kdf();
  const recoveryKdf = newHkdfKdf();
  const bundle: NewBundle = {
    publicKey: toBase64(pair.publicKey),
    wrappedByPassphrase: toBase64(wrapSecret(await deriveFromPassphrase(passphrase, passphraseKdf), pair.secretKey, 'passphrase')),
    passphraseKdf,
    wrappedByRecovery: toBase64(wrapSecret(deriveFromPhrase(recoveryPhrase, recoveryKdf), pair.secretKey, 'recovery')),
    recoveryKdf,
    pqPublicKey: toBase64(pqKeyPair(pair.secretKey).publicKey), // format v4 (roadmap 6.1)
  };
  return { bundle, pair };
}

export interface StoredBundle {
  publicKey: string;
  wrappedByPassphrase: string;
  passphraseKdf: Kdf;
  wrappedByRecovery: string;
  recoveryKdf: Kdf;
}

function checkPublicKey(bundle: StoredBundle, secretKey: Uint8Array): KeyPair {
  const publicKey = x25519.getPublicKey(secretKey);
  if (toBase64(publicKey) !== bundle.publicKey) throw new SealedError('These keys do not belong to this account');
  return { secretKey, publicKey };
}

export async function unlockWithPassphrase(bundle: StoredBundle, passphrase: string): Promise<KeyPair> {
  if (bundle.passphraseKdf.alg !== 'argon2id') throw new SealedError('Unsupported key format');
  const key = await deriveFromPassphrase(passphrase, bundle.passphraseKdf);
  return checkPublicKey(
    bundle,
    unwrapSecret(key, fromBase64(bundle.wrappedByPassphrase), 'passphrase', 'That passphrase is not right.'),
  );
}

export function unlockWithRecoveryPhrase(bundle: StoredBundle, phrase: string): KeyPair {
  if (bundle.recoveryKdf.alg !== 'hkdf-sha256') throw new SealedError('Unsupported key format');
  const key = deriveFromPhrase(phrase, bundle.recoveryKdf);
  return checkPublicKey(
    bundle,
    unwrapSecret(key, fromBase64(bundle.wrappedByRecovery), 'recovery', 'That recovery phrase does not match this account.'),
  );
}

/** New passphrase wrap for the same secret key (change, or set a new one after recovery). */
export async function rewrapPassphrase(secretKey: Uint8Array, passphrase: string) {
  const passphraseKdf = await newArgon2Kdf();
  return {
    wrappedByPassphrase: toBase64(wrapSecret(await deriveFromPassphrase(passphrase, passphraseKdf), secretKey, 'passphrase')),
    passphraseKdf,
  };
}

/** Groups of four hex digits of SHA-256(public key)[0..16]; matches the server's fingerprint. */
export function fingerprint(publicKey: Uint8Array): string {
  const hex = Array.from(sha256(publicKey).subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.match(/.{4}/g)!.join(' ');
}

// ---- Piece 2: vault data keys wrapped per member ---------------------------------------------------

export function generateVaultKey(): Uint8Array {
  return randomBytes(32);
}

function boxInfo(vaultId: string, version: number, recipientId: string): Uint8Array {
  return encoder.encode(`lock:vault-key:v1:${vaultId}:${version}:${recipientId}`);
}

/**
 * Sealed-box style: an ephemeral X25519 key per wrap, so only the recipient's secret key opens it. The
 * vault, version and recipient are bound in (HKDF info and AAD): a wrap can't be replayed for another
 * vault, version or member.
 */
export function wrapVaultKey(
  vaultKey: Uint8Array,
  recipientPublicKey: Uint8Array,
  vaultId: string,
  version: number,
  recipientId: string,
): Uint8Array {
  const ephemeral = x25519.utils.randomSecretKey();
  const ephemeralPublic = x25519.getPublicKey(ephemeral);
  const shared = x25519.getSharedSecret(ephemeral, recipientPublicKey);
  const info = boxInfo(vaultId, version, recipientId);
  const key = hkdf(sha256, shared, concat(ephemeralPublic, recipientPublicKey), info, 32);
  const nonce = randomBytes(NONCE);
  return concat(Uint8Array.of(FORMAT_V1), ephemeralPublic, nonce, gcm(key, nonce, info).encrypt(vaultKey));
}

export function unwrapVaultKey(
  wrapped: Uint8Array,
  pair: KeyPair,
  vaultId: string,
  version: number,
  recipientId: string,
): Uint8Array {
  if (wrapped.length !== 93 || wrapped[0] !== FORMAT_V1) throw new SealedError('Unsupported vault key format');
  const ephemeralPublic = wrapped.subarray(1, 33);
  const shared = x25519.getSharedSecret(pair.secretKey, ephemeralPublic);
  const info = boxInfo(vaultId, version, recipientId);
  const key = hkdf(sha256, shared, concat(ephemeralPublic, pair.publicKey), info, 32);
  try {
    return gcm(key, wrapped.subarray(33, 33 + NONCE), info).decrypt(wrapped.subarray(33 + NONCE));
  } catch {
    throw new SealedError('This vault key was not wrapped for you');
  }
}

// ---- Authenticated vault-key wraps (format v2, security review F2) ---------------------------------

export const VAULT_KEY_FORMAT_V2 = 2;

/** Who wrapped a vault key: the device must know their public key to verify the wrap. */
export interface WrapSender {
  userId: string;
  publicKey: Uint8Array;
}

function authInfo(vaultId: string, version: number, recipientId: string, senderId: string): Uint8Array {
  return encoder.encode(`lock:vault-key:v2:${vaultId}:${version}:${recipientId}:${senderId}`);
}

/**
 * HPKE Auth-mode style wrap: the AES key comes from X25519(ephemeral, recipient) and from
 * X25519(sender static, recipient). Only the holder of the sender's secret key could have produced it,
 * so a server inserting a vault key it chose (wrapped to members' public keys) is detected on unwrap.
 * Layout as v1: 0x02 || ephemeral public(32) || nonce(12) || ct(32) + tag(16) = 93 bytes.
 */
export function wrapVaultKeyAuth(
  vaultKey: Uint8Array,
  recipientPublicKey: Uint8Array,
  vaultId: string,
  version: number,
  recipientId: string,
  sender: { userId: string; pair: KeyPair },
): Uint8Array {
  const ephemeral = x25519.utils.randomSecretKey();
  const ephemeralPublic = x25519.getPublicKey(ephemeral);
  const ikm = concat(x25519.getSharedSecret(ephemeral, recipientPublicKey), x25519.getSharedSecret(sender.pair.secretKey, recipientPublicKey));
  const info = authInfo(vaultId, version, recipientId, sender.userId);
  const key = hkdf(sha256, ikm, concat(ephemeralPublic, recipientPublicKey, sender.pair.publicKey), info, 32);
  const nonce = randomBytes(NONCE);
  return concat(Uint8Array.of(VAULT_KEY_FORMAT_V2), ephemeralPublic, nonce, gcm(key, nonce, info).encrypt(vaultKey));
}

export function unwrapVaultKeyAuth(
  wrapped: Uint8Array,
  pair: KeyPair,
  vaultId: string,
  version: number,
  recipientId: string,
  sender: WrapSender,
): Uint8Array {
  if (wrapped.length !== 93 || wrapped[0] !== VAULT_KEY_FORMAT_V2) throw new SealedError('Unsupported vault key format');
  const ephemeralPublic = wrapped.subarray(1, 33);
  const ikm = concat(x25519.getSharedSecret(pair.secretKey, ephemeralPublic), x25519.getSharedSecret(pair.secretKey, sender.publicKey));
  const info = authInfo(vaultId, version, recipientId, sender.userId);
  const key = hkdf(sha256, ikm, concat(ephemeralPublic, pair.publicKey, sender.publicKey), info, 32);
  try {
    return gcm(key, wrapped.subarray(33, 33 + NONCE), info).decrypt(wrapped.subarray(33 + NONCE));
  } catch {
    throw new SealedError('This vault key was not wrapped for you by the member it claims');
  }
}

// ---- Hybrid post-quantum wraps (format v4, roadmap 6.1) ---------------------------------------------

export const VAULT_KEY_FORMAT_V4 = 4;
const KEM_CT = 1088;

/**
 * The account's ML-KEM-768 key pair, derived from its X25519 secret: seed = HKDF-SHA256(secret, no salt,
 * "lock:ml-kem-768-seed:v4", 64). Nothing new to store, wrap, back up or hand over in device approval.
 */
export function pqKeyPair(secretKey: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return ml_kem768.keygen(hkdf(sha256, secretKey, new Uint8Array(0), encoder.encode('lock:ml-kem-768-seed:v4'), 64));
}

function hybridInfo(vaultId: string, version: number, recipientId: string, senderId: string): Uint8Array {
  return encoder.encode(`lock:vault-key:v4:${vaultId}:${version}:${recipientId}:${senderId}`);
}

export interface HybridRecipient {
  publicKey: Uint8Array;
  pqPublicKey: Uint8Array;
}

/**
 * Format v4: the v2 authenticated wrap plus an ML-KEM-768 encapsulation to the recipient. The AES key
 * needs both X25519 shares and the ML-KEM shared secret, so a future quantum computer that breaks X25519
 * still can't open recorded wraps (harvest now, decrypt later), and a flaw in ML-KEM alone doesn't
 * weaken today's security. Layout: 0x04 || eph(32) || kemCt(1088) || nonce(12) || ct(32) + tag(16).
 */
export function wrapVaultKeyHybrid(
  vaultKey: Uint8Array,
  recipient: HybridRecipient,
  vaultId: string,
  version: number,
  recipientId: string,
  sender: { userId: string; pair: KeyPair },
): Uint8Array {
  const ephemeral = x25519.utils.randomSecretKey();
  const ephemeralPublic = x25519.getPublicKey(ephemeral);
  const kem = ml_kem768.encapsulate(recipient.pqPublicKey);
  const ikm = concat(
    x25519.getSharedSecret(ephemeral, recipient.publicKey),
    x25519.getSharedSecret(sender.pair.secretKey, recipient.publicKey),
    kem.sharedSecret,
  );
  const info = hybridInfo(vaultId, version, recipientId, sender.userId);
  const salt = concat(ephemeralPublic, recipient.publicKey, sender.pair.publicKey, kem.cipherText);
  const key = hkdf(sha256, ikm, salt, info, 32);
  const nonce = randomBytes(NONCE);
  return concat(Uint8Array.of(VAULT_KEY_FORMAT_V4), ephemeralPublic, kem.cipherText, nonce, gcm(key, nonce, info).encrypt(vaultKey));
}

export function unwrapVaultKeyHybrid(
  wrapped: Uint8Array,
  pair: KeyPair,
  vaultId: string,
  version: number,
  recipientId: string,
  sender: WrapSender,
): Uint8Array {
  if (wrapped.length !== 1 + 32 + KEM_CT + NONCE + 48 || wrapped[0] !== VAULT_KEY_FORMAT_V4) {
    throw new SealedError('Unsupported vault key format');
  }
  const ephemeralPublic = wrapped.subarray(1, 33);
  const kemCt = wrapped.subarray(33, 33 + KEM_CT);
  const nonce = wrapped.subarray(33 + KEM_CT, 33 + KEM_CT + NONCE);
  const ikm = concat(
    x25519.getSharedSecret(pair.secretKey, ephemeralPublic),
    x25519.getSharedSecret(pair.secretKey, sender.publicKey),
    ml_kem768.decapsulate(kemCt, pqKeyPair(pair.secretKey).secretKey),
  );
  const info = hybridInfo(vaultId, version, recipientId, sender.userId);
  const key = hkdf(sha256, ikm, concat(ephemeralPublic, pair.publicKey, sender.publicKey, kemCt), info, 32);
  try {
    return gcm(key, nonce, info).decrypt(wrapped.subarray(33 + KEM_CT + NONCE));
  } catch {
    throw new SealedError('This vault key was not wrapped for you by the member it claims');
  }
}

/** The format byte of a stored wrapped vault key (1 = legacy anonymous, 2 = authenticated, 4 = hybrid PQ). */
export function wrapFormat(wrapped: Uint8Array): number {
  return wrapped[0];
}

// ---- Piece 3: content fields -------------------------------------------------------------------------

/** Same layout and AAD as the server's ContentCipher: nonce(12) || ciphertext+tag, AAD "recordId:field". */
export function encryptField(vaultKey: Uint8Array, recordId: string, field: string, plaintext: string): string {
  const nonce = randomBytes(NONCE);
  const ct = gcm(vaultKey, nonce, encoder.encode(`${recordId}:${field}`)).encrypt(encoder.encode(plaintext));
  return toBase64(concat(nonce, ct));
}

export function decryptField(vaultKey: Uint8Array, recordId: string, field: string, ciphertext: string): string {
  const blob = fromBase64(ciphertext);
  try {
    return decoder.decode(gcm(vaultKey, blob.subarray(0, NONCE), encoder.encode(`${recordId}:${field}`)).decrypt(blob.subarray(NONCE)));
  } catch {
    throw new SealedError('This content could not be decrypted');
  }
}

export function encryptOptional(vaultKey: Uint8Array, recordId: string, field: string, value: string | null | undefined) {
  return value == null || value === '' ? null : encryptField(vaultKey, recordId, field, value);
}

export function decryptOptional(vaultKey: Uint8Array, recordId: string, field: string, value: string | null | undefined) {
  return value == null ? null : decryptField(vaultKey, recordId, field, value);
}

// ---- Format v3: one subkey per purpose (security review I4) ----------------------------------------

export type SubkeyPurpose = 'content' | 'media' | 'search';

/**
 * Separate keys for content, media and search, each HKDF-SHA256(vault key, no salt,
 * "lock:subkey:<purpose>:v3"). The vault key itself is no longer used directly by any cipher, so no
 * key serves two algorithms (AES-GCM and HMAC/HKDF) at once.
 */
export function subkey(vaultKey: Uint8Array, purpose: SubkeyPurpose): Uint8Array {
  return hkdf(sha256, vaultKey, new Uint8Array(0), encoder.encode(`lock:subkey:${purpose}:v3`), 32);
}

/** A content field in format v3: same layout and AAD as before, under the content subkey. */
export function encryptContent(vaultKey: Uint8Array, recordId: string, field: string, plaintext: string): string {
  return encryptField(subkey(vaultKey, 'content'), recordId, field, plaintext);
}

/**
 * Opens a content field written under the content subkey (v3), or under the vault key directly (the
 * fields written before v3). Either way the AAD binds it to its record and field.
 */
export function decryptContent(vaultKey: Uint8Array, recordId: string, field: string, ciphertext: string): string {
  try {
    return decryptField(subkey(vaultKey, 'content'), recordId, field, ciphertext);
  } catch {
    return decryptField(vaultKey, recordId, field, ciphertext);
  }
}

export function encryptContentOptional(vaultKey: Uint8Array, recordId: string, field: string, value: string | null | undefined) {
  return value == null || value === '' ? null : encryptContent(vaultKey, recordId, field, value);
}

export function decryptContentOptional(vaultKey: Uint8Array, recordId: string, field: string, value: string | null | undefined) {
  return value == null ? null : decryptContent(vaultKey, recordId, field, value);
}
