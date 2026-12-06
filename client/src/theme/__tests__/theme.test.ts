/// <reference types="jest" />

import { themes, type Theme } from '..';

jest.mock('react-native', () => ({ Platform: { select: (o: { default: unknown }) => o.default }, useColorScheme: () => 'light' }));

/** WCAG 2.1 relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT: (keyof Theme)[] = ['text', 'textMuted', 'textFaint', 'accent', 'danger', 'locked', 'sealing', 'draft'];
const SURFACES: (keyof Theme)[] = ['background', 'surface', 'surfaceMuted', 'heroStart', 'heroEnd'];

/** Roadmap 6.4 (EN 301 549 / WCAG 2.1 AA 1.4.3): every text colour is readable on every surface. */
describe.each(Object.entries(themes))('%s theme contrast', (_name, t) => {
  test.each(TEXT.flatMap((fg) => SURFACES.map((bg) => [fg, bg] as const)))('%s on %s ≥ 4.5:1', (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });

  test('button and alert pairs ≥ 4.5:1', () => {
    expect(contrast(t.inkText, t.ink)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.danger, t.dangerSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.accent, t.accentSoft)).toBeGreaterThanOrEqual(4.5);
  });
});
