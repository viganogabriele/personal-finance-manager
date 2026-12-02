/** Design tokens. See project-docs/personal-finance-manager/DESIGN.md. */
export const color = {
  bg: '#0A0A0A',
  surface: '#161616',
  surfaceInset: '#0F0F0F',
  surfaceRaised: '#1F1F1F',
  surfacePressed: '#262626',
  sheet: '#141414',
  border: '#242424',
  text: '#F5F5F5',
  textSecondary: '#8C8C8C',
  textMuted: '#5C5C5C',
  white: '#FFFFFF',
  black: '#000000',
  accentFrom: '#F26A2E',
  accentTo: '#E5484D',
  accent: '#EE5E37',
  positive: '#3DD68C',
  negative: '#F0605D',
  warning: '#F5B935',
  blue: '#2F6BEA',
  purple: '#7C4DFF',
  orange: '#F07A2A',
  glow: 'rgba(242, 106, 46, 0.22)',
} as const;

export const categoryPalette = [
  '#F07A2A', '#2F6BEA', '#7C4DFF', '#E5484D', '#3DD68C',
  '#F5B935', '#22B8CF', '#E35D9B', '#FF8A65', '#A3E635',
] as const;

export const radius = { card: 22, inset: 16, row: 14, icon: 12, chip: 17, button: 16, pill: 33, sheet: 30, dialog: 26, round: 999 } as const;

/** Fixed sizes shared by the screens (DESIGN.md → Misure fisse). */
export const size = { iconButton: 40, actionButton: 48, kpiHeight: 96, tab: 54, fab: 62 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 } as const;

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

export const type = {
  display: { fontFamily: font.semibold, fontSize: 36, lineHeight: 44, letterSpacing: -1.2, color: color.text },
  title: { fontFamily: font.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.8, color: color.text },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2, color: color.text },
  cardTitle: { fontFamily: font.semibold, fontSize: 15, lineHeight: 20, color: color.text },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: color.text },
  bodyStrong: { fontFamily: font.medium, fontSize: 15, lineHeight: 21, color: color.text },
  label: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, color: color.textSecondary },
  caption: { fontFamily: font.regular, fontSize: 12, lineHeight: 17, color: color.textSecondary },
  amount: { fontFamily: font.semibold, fontSize: 15, lineHeight: 20, color: color.text, fontVariant: ['tabular-nums' as const] },
} as const;

/** Width at which the web/desktop layout switches to a sidebar and multi-column content. */
export const desktopBreakpoint = 1024;

export function withAlpha(hex: string, alpha: number) {
  const value = Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0');
  return `${hex.slice(0, 7)}${value}`;
}
