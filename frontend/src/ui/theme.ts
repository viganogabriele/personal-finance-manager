/**
 * Design tokens (direction A · Notte). See project-docs/personal-finance-manager/DESIGN.md.
 *
 * Two palettes, dark (main) and light. The active one is chosen once, when the app starts, from the preference saved
 * on this device (Automatico / Scuro / Chiaro, see theme-preference.ts) and the system appearance: screens keep
 * importing `color` and get the right values without changes. Changing the preference reloads the app.
 *
 * This file must stay importable from Node (domain tests import categoryPalette): no top-level React Native imports.
 */

export type Scheme = 'dark' | 'light';
export type ThemePreference = 'auto' | Scheme;
export const themePreferenceKey = 'quadra.theme';

const dark = {
  bg: '#0B0B0C',
  surface: '#151516',
  surfaceInset: '#101011',
  surfaceRaised: '#1D1D1F',
  surfacePressed: '#27272A',
  sheet: '#161618',
  border: '#232325',
  borderStrong: '#303034',
  text: '#F4F4F5',
  textSecondary: '#A1A1A8',
  // ≥ 4.5:1 on every dark surface (P6-03).
  textMuted: '#86868E',
  /** Action and selection only, never a value. */
  accent: '#A99BFF',
  accentFrom: '#BDB2FF',
  accentTo: '#8B7CF6',
  /** Text and icons on the accent (the + button, badges, "Nuova spesa"). */
  onAccent: '#15112E',
  /** Selected chip, segment, tab and the one primary button of a screen. */
  selected: '#F4F4F5',
  onSelected: '#0B0B0C',
  positive: '#5EC557',
  negative: '#FF5A52',
  warning: '#F5A524',
  dangerSurface: '#2E2224',
  /** Disabled buttons and fields: a flat surface with readable but quiet text, never a faded gradient (AUDIT T-04). */
  disabledBg: '#1F1F22',
  disabledText: '#75757D',
  blue: '#5B7CFA',
  purple: '#9B7BFF',
  orange: '#F2B33D',
  /** The only blurred surface: the tab bar. */
  tabBar: '#1C1C1EDB',
  veil: '#0000009E',
  chartGrid: '#FFFFFF1A',
  chartMuted: '#3A3A3F',
  /** Darkening on top of the accent (hover, key caps on "Nuova spesa"). */
  shade: '#0000001A',
  shadeStrong: '#00000024',
} as const;

const light: { [K in keyof typeof dark]: string } = {
  bg: '#F4F4F6',
  surface: '#FFFFFF',
  surfaceInset: '#F8F8FA',
  surfaceRaised: '#F1F1F4',
  surfacePressed: '#E7E7EC',
  sheet: '#FFFFFF',
  border: '#E6E6EA',
  borderStrong: '#D6D6DC',
  text: '#141416',
  textSecondary: '#5E5E67',
  // ≥ 4.5:1 on every light surface (P6-03).
  textMuted: '#6B6B74',
  accent: '#6A58E0',
  accentFrom: '#6A58E0',
  accentTo: '#4A37C2',
  onAccent: '#FFFFFF',
  selected: '#141416',
  onSelected: '#FFFFFF',
  positive: '#186A3C',
  negative: '#B3261F', // ≥ 4.5:1 also on its own 14 % tint (P6-03)
  warning: '#835205',
  dangerSurface: '#FCEDEC',
  disabledBg: '#E9E9EE',
  disabledText: '#80808A',
  blue: '#3F5FE0',
  purple: '#7A55F0',
  orange: '#C98A12',
  tabBar: '#FFFFFFE0',
  veil: '#14141652',
  chartGrid: '#1414161A',
  chartMuted: '#D9D9DF',
  shade: '#0000001A',
  shadeStrong: '#00000024',
};

/** Ten category tints that are neither the green nor the red of the status colours (DESIGN.md → Palette categorie). */
export const categoryPalettes: Record<Scheme, readonly string[]> = {
  // Saturated but soft: they read as one family next to the violet accent, and stay apart from each other in a donut.
  dark: ['#6F86FF', '#A47BFF', '#FF6FAE', '#FFB443', '#2CCFC0', '#4CB0FF', '#FF8A5B', '#D9A66E', '#8FA0BD', '#E26CF0'],
  light: ['#4A5FE6', '#7C4DEB', '#D6337F', '#C77A06', '#0E8F84', '#1F7FCC', '#D25A26', '#9A6B35', '#5E6E8C', '#B032C2'],
};

/** Tints stored by earlier versions: still recognised, shown with the tint at the same position. */
export const legacyCategoryPalette = ['#5B7CFA', '#9B7BFF', '#E46BB0', '#F2B33D', '#2BB3C0', '#56A8F5', '#C08CF0', '#C9A27A', '#8E9AAF', '#C7C35A'] as const;

/**
 * Gradient KPI cards (from direction B, at most three per screen, only on Analisi and Conti). Same values in both
 * themes: the card is its own dark surface with white text. The colour says which number it is.
 */
export const kpiGradients = {
  // Muted tones (saturation ~30-45 %) so the cards sit with the neutral surfaces instead of shouting over them.
  // White text keeps at least 6:1 on the first two stops, where the label and the figure are.
  spent: ['#7C4A8C', '#623A70', '#2E2234'],
  budget: ['#7E5A33', '#664828', '#30261C'],
  balance: ['#465B9E', '#384A82', '#1F2539'],
  invest: ['#5E50A0', '#4C4185', '#25213D'],
} as const;
export type KpiKind = keyof typeof kpiGradients;
/** Text, pill and border on a gradient KPI card. */
export const kpiInk = { text: '#FFFFFF', textSecondary: '#FFFFFFDB', pill: '#FFFFFF2B', border: '#FFFFFF2E', tile: '#FFFFFF' } as const;

declare const require: (id: string) => any;

function isReactNative() {
  return typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
}

function readStoredPreference(): ThemePreference {
  let value: string | null = null;
  try {
    if (isReactNative()) value = require('expo-sqlite/kv-store').Storage.getItemSync(themePreferenceKey);
    else if (typeof window !== 'undefined' && window.localStorage) value = window.localStorage.getItem(themePreferenceKey);
  } catch {
    value = null;
  }
  return value === 'dark' || value === 'light' ? value : 'auto';
}

/** The appearance of the system right now (iPhone setting or the browser's prefers-color-scheme). */
export function systemScheme(): Scheme {
  try {
    if (isReactNative()) return require('react-native').Appearance.getColorScheme() === 'light' ? 'light' : 'dark';
    if (typeof window !== 'undefined' && window.matchMedia) return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch {
    // Fall through to the main theme.
  }
  return 'dark';
}

/** The preference read when the app started. */
export const themePreference: ThemePreference = readStoredPreference();
/** The palette in use until the next start. The static Web render (no window) is always dark. */
export const scheme: Scheme = themePreference === 'auto' ? systemScheme() : themePreference;

export const color = scheme === 'light' ? light : dark;
/** Both palettes, for the contrast tests. */
export const palettes = { dark, light } as const;
export const categoryPalette = categoryPalettes[scheme];

/** Shadows: none in the dark theme (depth comes from lightness), a soft one in the light theme. */
export const elevation = scheme === 'light'
  ? { card: '0px 1px 2px rgba(20,20,22,0.04), 0px 6px 20px rgba(20,20,22,0.05)', float: '0px 16px 40px rgba(20,20,22,0.14)',
    accent: '0px 10px 24px rgba(86,67,209,0.35)' }
  : { card: undefined, float: '0px 18px 40px rgba(0,0,0,0.55)', accent: '0px 10px 28px rgba(139,124,246,0.45)' };

export const radius = { card: 24, inset: 16, row: 14, icon: 13, chip: 20, button: 14, pill: 999, sheet: 30, dialog: 28, round: 999 } as const;

/** Fixed sizes shared by the screens (DESIGN.md → Misure fisse). */
export const size = { iconButton: 44, actionButton: 52, kpiHeight: 96, tab: 70, fab: 62, tap: 44 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

/** Durations in milliseconds; the press scale is the same everywhere. */
export const motion = { fast: 120, base: 220, sheet: 380, pressScale: 0.97 } as const;

export const font = {
  light: 'Inter_300Light',
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

export const type = {
  display: { fontFamily: font.light, fontSize: 40, lineHeight: 46, letterSpacing: -1, color: color.text, fontVariant: ['tabular-nums' as const] },
  title: { fontFamily: font.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.7, color: color.text },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2, color: color.text },
  cardTitle: { fontFamily: font.semibold, fontSize: 15, lineHeight: 20, color: color.text },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: color.text },
  bodyStrong: { fontFamily: font.medium, fontSize: 15, lineHeight: 21, color: color.text },
  label: { fontFamily: font.medium, fontSize: 12.5, lineHeight: 16, color: color.textSecondary },
  caption: { fontFamily: font.regular, fontSize: 12.5, lineHeight: 17, color: color.textSecondary },
  amount: { fontFamily: font.semibold, fontSize: 15, lineHeight: 20, color: color.text, fontVariant: ['tabular-nums' as const] },
} as const;

/** Width at which the web/desktop layout switches to a sidebar and multi-column content. */
export const desktopBreakpoint = 1024;

export function withAlpha(hex: string, alpha: number) {
  const value = Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0');
  return `${hex.slice(0, 7)}${value}`;
}
