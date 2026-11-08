import { Platform, useColorScheme } from 'react-native';

/**
 * "Warm keepsake" (UI redesign, 2026-12-06): warm paper neutrals, ink for primary actions, one amber
 * accent ("preserved"), and a soft amber dawn behind the top of key screens. Headlines are set in a
 * serif, like the title page of an album; everything else stays in the system sans for legibility.
 *
 * Every text colour meets WCAG 2.1 AA (4.5:1) on every surface it's drawn on, including the hero
 * gradient's two ends, in both themes; theme.test.ts checks it (roadmap 6.4, EN 301 549).
 */
const light = {
  background: '#FAF6EF',
  surface: '#FFFFFF',
  surfaceMuted: '#F3EDE3',
  text: '#1A1510',
  textMuted: '#645C52',
  textFaint: '#6B655D',
  border: '#EAE2D6',
  ink: '#1A1510', // primary buttons
  inkText: '#FAF6EF',
  accent: '#8E5A24',
  accentSoft: '#F4E6D3',
  accentText: '#FFFFFF',
  draft: '#6B655D',
  sealing: '#86591A',
  locked: '#2F7350',
  danger: '#B8322A',
  dangerSoft: '#FBECEA',
  /** The hero's amber dawn, top to bottom (fades into `background`). */
  heroStart: '#F3E3CC',
  heroEnd: '#FAF6EF',
  /** Scrim over cover photos so their white caption stays readable. */
  scrim: 'rgba(20, 14, 8, 0.62)',
  onPhoto: '#FFFFFF',
  shadow: '#5A3A14',
};

const dark: typeof light = {
  background: '#100E0B',
  surface: '#1A1714',
  surfaceMuted: '#24201B',
  text: '#F5F0E8',
  textMuted: '#A39A8F',
  textFaint: '#958E85',
  border: '#2C2721',
  ink: '#F5F0E8',
  inkText: '#100E0B',
  accent: '#E4B373',
  accentSoft: '#2D2318',
  accentText: '#100E0B',
  draft: '#A39A8F',
  sealing: '#E7B65E',
  locked: '#7DC9A0',
  danger: '#F47D71',
  dangerSoft: '#301B17',
  heroStart: '#2A2016',
  heroEnd: '#100E0B',
  scrim: 'rgba(0, 0, 0, 0.6)',
  onPhoto: '#FFFFFF',
  shadow: '#000000',
};

export type Theme = typeof light;

/** Both palettes, for the contrast checks in theme.test.ts. */
export const themes = { light, dark } as const;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };
export const radius = { sm: 10, md: 14, lg: 22, xl: 28, pill: 999 };

export const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** System serif for headlines: New York/Georgia on iOS, Noto Serif on Android, Georgia on the web. */
export const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, "Times New Roman", serif' });

/** A soft, warm lift for cards and the hero (iOS shadow, Android elevation, web box-shadow). */
export function elevation(t: Theme, level: 1 | 2 = 1) {
  return {
    shadowColor: t.shadow,
    shadowOpacity: level === 1 ? 0.07 : 0.12,
    shadowRadius: level === 1 ? 16 : 24,
    shadowOffset: { width: 0, height: level === 1 ? 6 : 10 },
    elevation: level === 1 ? 2 : 5,
  };
}
