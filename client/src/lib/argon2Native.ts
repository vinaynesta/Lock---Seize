import { Platform } from 'react-native';

export type Sodium = typeof import('react-native-libsodium');

/** libsodium through JSI (react-native-libsodium), or null where this build doesn't have it. */
export function loadSodium(): Sodium | null {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-libsodium') as Sodium;
  } catch {
    return null; // not linked into this build (e.g. Expo Go)
  }
}
