/**
 * Argon2id for the Sealed Vault passphrase (security review F9). Two engines:
 *
 *   native: libsodium's crypto_pwhash (react-native-libsodium, JSI), fast enough for 64 MiB / 3 passes;
 *   JS:     @noble/hashes argon2idAsync, used where native isn't available (web, Expo Go, tests) or
 *           doesn't pass the self-test. Plain JS needs seconds at 64 MiB, so it keeps the OWASP floor.
 *
 * Both compute standard Argon2id (RFC 9106, version 0x13). libsodium fixes parallelism at 1, so native
 * is used only for p = 1, which every bundle Lock creates has. Before native is trusted, a fixed test
 * input must give the same bytes from both engines; any difference disables native for the session, so
 * a misbuilt native module can never lock anyone out of their keys.
 *
 * Parameters are stored with each wrapped key (passphraseKdf), so a bundle made at 64 MiB on one phone
 * still opens on another device with the JS engine, just more slowly.
 */
import './cryptoRandom';
import { argon2idAsync } from '@noble/hashes/argon2';

import { loadSodium, type Sodium } from './argon2Native';

export interface Argon2Params {
  m: number; // KiB
  t: number;
  p: number;
}

/** OWASP's floor: the cost for passphrases set where only the JS engine runs. */
export const JS_ARGON2: Argon2Params = { m: 19_456, t: 2, p: 1 };
/** The cost for passphrases set where native Argon2 is available (review F9). */
export const NATIVE_ARGON2: Argon2Params = { m: 65_536, t: 3, p: 1 };
/** libsodium's crypto_pwhash_ALG_ARGON2ID13. */
const ALG_ARGON2ID13 = 2;

let nativeState: Promise<Sodium | null> | null = null;

/** Known-answer check: native and JS must agree on a fixed input before native is used. */
async function selfTest(sodium: Sodium): Promise<boolean> {
  try {
    if (sodium.crypto_pwhash_ALG_DEFAULT !== ALG_ARGON2ID13) return false;
    const password = new TextEncoder().encode('lock argon2 self-test');
    const salt = Uint8Array.from({ length: 16 }, (_, i) => i * 7 + 1);
    const params = { m: 1024, t: 2, p: 1 };
    const native = sodium.crypto_pwhash(32, password, salt, params.t, params.m * 1024, ALG_ARGON2ID13);
    const js = await argon2idAsync(password, salt, { ...params, dkLen: 32 });
    return native.length === js.length && native.every((b, i) => b === js[i]);
  } catch {
    return false;
  }
}

/** The native engine, if this build has one that passes the self-test (checked once per session). */
export function nativeArgon2(): Promise<Sodium | null> {
  nativeState ??= (async () => {
    const sodium = loadSodium();
    return sodium && (await selfTest(sodium)) ? sodium : null;
  })();
  return nativeState;
}

/** Test hook: forget the engine choice. */
export function resetArgon2Engine() {
  nativeState = null;
}

export async function argon2id(password: Uint8Array, salt: Uint8Array, params: Argon2Params): Promise<Uint8Array> {
  const sodium = params.p === 1 ? await nativeArgon2() : null;
  if (sodium) return sodium.crypto_pwhash(32, password, salt, params.t, params.m * 1024, ALG_ARGON2ID13);
  return argon2idAsync(password, salt, { m: params.m, t: params.t, p: params.p, dkLen: 32 });
}

/** The cost to use for a passphrase set now: higher where native Argon2 runs. */
export async function preferredArgon2(): Promise<Argon2Params> {
  return (await nativeArgon2()) ? NATIVE_ARGON2 : JS_ARGON2;
}
