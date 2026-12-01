export type Sodium = typeof import('react-native-libsodium');

/** Web: no native Argon2 (Sealed Vaults are native-first), and libsodium's ~1 MB web build stays out of the bundle. */
export function loadSodium(): Sodium | null {
  return null;
}
