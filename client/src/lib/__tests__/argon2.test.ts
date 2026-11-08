/// <reference types="jest" />

import { argon2id, JS_ARGON2, NATIVE_ARGON2, preferredArgon2, resetArgon2Engine } from '../argon2';
import { createBundle, generateRecoveryPhrase, unlockWithPassphrase } from '../sealed';

// jest.mock calls are hoisted above these imports by babel-jest. Variables named mock* may be used inside.
let mockMode: 'agree' | 'disagree' | 'missing' = 'agree';
const mockCalls: number[] = [];
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('expo-crypto', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  getRandomValues: <T extends Uint8Array>(a: T) => require('node:crypto').webcrypto.getRandomValues(a),
}));
jest.mock('react-native-libsodium', () => {
  if (mockMode === 'missing') throw new Error('native module not linked');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { argon2id: reference } = require('@noble/hashes/argon2');
  return {
    crypto_pwhash_ALG_DEFAULT: 2,
    crypto_pwhash: (len: number, pw: Uint8Array, salt: Uint8Array, ops: number, memBytes: number) => {
      mockCalls.push(memBytes);
      return mockMode === 'agree' ? reference(pw, salt, { t: ops, m: memBytes / 1024, p: 1, dkLen: len }) : new Uint8Array(len);
    },
  };
});

const pw = new TextEncoder().encode('maple river cloud tiger');
const salt = new Uint8Array(16).fill(9);

/** Security review F9: native Argon2 only when it agrees with the JS engine; a higher cost then. */
describe('Argon2 engine choice', () => {
  jest.setTimeout(120_000);
  beforeEach(() => {
    resetArgon2Engine();
    jest.resetModules();
    mockCalls.length = 0;
  });

  test('a native engine that agrees is used, and new passphrases get 64 MiB / 3 passes', async () => {
    mockMode = 'agree';
    expect(await preferredArgon2()).toEqual(NATIVE_ARGON2);
    await argon2id(pw, salt, { m: 1024, t: 2, p: 1 });
    expect(mockCalls.at(-1)).toBe(1024 * 1024); // memory limit passed in bytes
  });

  test('a native engine that disagrees with the reference is never trusted', async () => {
    mockMode = 'disagree';
    expect(await preferredArgon2()).toEqual(JS_ARGON2);
    const out = await argon2id(pw, salt, { m: 1024, t: 2, p: 1 });
    expect(out.some((b) => b !== 0)).toBe(true); // JS result, not the bogus native zeros
  });

  test('without a native module the JS engine is used', async () => {
    mockMode = 'missing';
    expect(await preferredArgon2()).toEqual(JS_ARGON2);
  });

  test('a bundle made at 64 MiB on a native device still unlocks with the JS engine', async () => {
    mockMode = 'agree';
    const { bundle, pair } = await createBundle('maple river cloud tiger', generateRecoveryPhrase());
    expect(bundle.passphraseKdf).toMatchObject({ m: 65_536, t: 3, p: 1 });
    resetArgon2Engine();
    mockMode = 'disagree'; // e.g. another device without native: falls back to JS
    const unlocked = await unlockWithPassphrase(bundle, 'maple river cloud tiger');
    expect(unlocked.publicKey).toEqual(pair.publicKey);
  });
});
