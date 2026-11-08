import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Neutral age screening (roadmap 6.5). The sign-up form asks for a full date of birth and never says
 * what the limit is. If the server refuses, this device remembers it, so going back and typing an older
 * date isn't the obvious next step. The date itself is never stored, here or on the server.
 */
const BLOCK_KEY = 'lock.signup.age-blocked';

/** "YYYY-MM-DD" from day, month and year fields, or null if they don't form a real date. */
export function toIsoDate(day: string, month: string, year: string): string | null {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y) || year.trim().length !== 4) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (date.getTime() > Date.now()) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export async function isSignUpBlocked(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(BLOCK_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function blockSignUp(): Promise<void> {
  try {
    await AsyncStorage.setItem(BLOCK_KEY, '1');
  } catch {
    // Best effort: the server's check is what counts.
  }
}
