import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { palette } from './presentation';
import { color, font } from '@/ui/theme';

export function DashboardLink({ href, children, label, style }: {
  href: Href;
  children: ReactNode;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={label} style={StyleSheet.flatten(style)}>
        {children}
      </Pressable>
    </Link>
  );
}

export function DashboardSection({ title, action, href, children }: {
  title: string;
  action?: string;
  href?: Href;
  children: ReactNode;
}) {
  return (
    <View style={dashboard.section}>
      <View style={dashboard.sectionHeader}>
        <Text accessibilityRole="header" style={dashboard.heading}>{title}</Text>
        {href && action && (
          <Link href={href} style={dashboard.sectionLink}>{action}</Link>
        )}
      </View>
      {children}
    </View>
  );
}

export const dashboard = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { alignSelf: 'center', width: '100%', maxWidth: 760, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 120, gap: 18 },
  title: { color: color.text, fontSize: 28, fontFamily: font.bold, letterSpacing: -0.8 },
  section: { gap: 8 },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  heading: { color: color.text, fontSize: 17, fontFamily: font.semibold },
  sectionLink: { color: color.textSecondary, fontSize: 13, fontFamily: font.medium, minHeight: 44, paddingVertical: 12 },
  panel: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.border, borderRadius: 22, padding: 14, gap: 10 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 12, rowGap: 4, paddingVertical: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  glyph: { width: 36, minHeight: 36, borderRadius: 12, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  glyphText: { color: palette.lavender, fontSize: 18, fontFamily: font.semibold },
  rowCopy: { flexBasis: 105, flexGrow: 1, gap: 3 },
  body: { color: color.text, fontSize: 15, fontFamily: font.medium },
  muted: { color: color.textSecondary, fontSize: 13, fontFamily: font.regular },
  amount: { color: color.text, fontSize: 15, fontFamily: font.semibold, fontVariant: ['tabular-nums'] },
  primary: { backgroundColor: color.white, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  primaryText: { color: color.black, fontSize: 15, fontFamily: font.semibold, textAlign: 'center' },
});
