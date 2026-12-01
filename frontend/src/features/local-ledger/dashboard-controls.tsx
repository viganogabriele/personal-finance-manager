import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { palette } from './presentation';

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
  screen: { flex: 1, backgroundColor: palette.background },
  content: { alignSelf: 'center', width: '100%', maxWidth: 620, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 36, gap: 22 },
  title: { color: palette.text, fontSize: 32, fontWeight: '700', letterSpacing: -1 },
  section: { gap: 8 },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  heading: { color: palette.text, fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
  sectionLink: { color: palette.lavender, fontSize: 14, fontWeight: '600', minHeight: 44, paddingVertical: 12 },
  panel: { backgroundColor: palette.panel, borderWidth: 1, borderColor: palette.border, borderRadius: 20, padding: 16, gap: 10 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 12, rowGap: 4, paddingVertical: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
  glyph: { width: 36, minHeight: 36, borderRadius: 12, backgroundColor: palette.border, alignItems: 'center', justifyContent: 'center' },
  glyphText: { color: palette.lavender, fontSize: 18, fontWeight: '600' },
  rowCopy: { flexBasis: 105, flexGrow: 1, gap: 3 },
  body: { color: palette.text, fontSize: 15, fontWeight: '600' },
  muted: { color: palette.secondary, fontSize: 14 },
  amount: { color: palette.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  primary: { backgroundColor: palette.accent, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  primaryText: { color: palette.accentText, fontSize: 15, fontWeight: '700', textAlign: 'center' },
});
