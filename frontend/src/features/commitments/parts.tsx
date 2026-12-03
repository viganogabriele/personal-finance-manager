import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { CurrencyCode } from '@/domain/ledger/money';
import { Amount, Card, ProgressBar } from '@/ui/components';
import { Icon } from '@/ui/icon';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

/**
 * Shared pieces of the Impegni pages (Da ricevere, Prestiti fatti, Da pagare, Abbonamenti): they all follow the
 * scheme of Conti — a summary card, a list, and the detail of the chosen item (a panel on desktop, under the row on iPhone).
 */

/** Money other people still have to give back is "in attesa": amber, never green (DESIGN → Un colore, un significato). */
export const awaitingTint = color.warning;

/** Amounts per currency, the preferred one first; a zero in `fallback` when there is nothing. */
export function sortedTotals(values: ReadonlyMap<CurrencyCode, number>, fallback: CurrencyCode): [CurrencyCode, number][] {
  if (!values.size) return [[fallback, 0]];
  return [...values].sort(([a], [b]) => (a === fallback ? -1 : b === fallback ? 1 : a.localeCompare(b)));
}

/** An amount that is waiting to come back: amber when it is not zero. */
export function AwaitingAmount({ currency, minorUnits, size = 16 }: { currency: CurrencyCode; minorUnits: number; size?: number }) {
  return <Amount value={{ currency, minorUnits }} size={size} style={minorUnits ? { color: awaitingTint } : undefined} />;
}

/** Summary card on top of every Impegni page: a label, the big figure(s), one line of context and the main action. */
export function SummaryCard({ icon, label, totals, awaiting, caption, children, footer }: {
  icon?: ReactNode;
  label: string;
  totals: [CurrencyCode, number][];
  awaiting?: boolean;
  caption?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card style={styles.summary}>
      <View style={styles.summaryTop}>
        {icon}
        <Text style={type.label}>{label}</Text>
      </View>
      <View style={styles.summaryTotals}>
        {totals.map(([currency, minorUnits]) => (
          <Amount key={currency} value={{ currency, minorUnits }} size={36}
            style={awaiting && minorUnits ? { color: awaitingTint } : undefined} />
        ))}
      </View>
      {!!caption && <Text style={type.caption}>{caption}</Text>}
      {children}
      {footer && <View style={styles.footer}>{footer}</View>}
    </Card>
  );
}

/** Small coloured pill next to an amount: "Restituito", "Saldato", "Concluso". */
export function StatusPill({ label, tint }: { label: string; tint: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: withAlpha(tint, 0.16) }]}>
      <Text numberOfLines={1} style={[styles.pillText, { color: tint }]}>{label}</Text>
    </View>
  );
}

/**
 * One row of an Impegni list: a 38 px leading icon or avatar (the same indent for people and expenses, AUDIT IMP-05),
 * title, subtitle, an optional progress bar and the amount. Separator lines start after the icon.
 */
export function CommitRow({ leading, title, subtitle, subtitleLines = 1, progress, progressTint, right, rightSub, href, onPress, selected, first, children }: {
  leading: ReactNode;
  title: string;
  subtitle?: string;
  /** Explanations (the starter rows) wrap on two lines instead of being cut. */
  subtitleLines?: number;
  progress?: number;
  progressTint?: string;
  right?: ReactNode;
  rightSub?: ReactNode;
  href?: Href;
  onPress?: () => void;
  selected?: boolean;
  first?: boolean;
  /** Detail shown under the row when it is chosen (iPhone). */
  children?: ReactNode;
}) {
  const body = (pressed: boolean) => (
    <View style={[styles.row, (pressed || selected) && { backgroundColor: color.surfaceRaised }]}>
      <View style={styles.leading}>{leading}</View>
      <View style={[styles.rowMain, !first && styles.divider]}>
        <View style={styles.copy}>
          <Text numberOfLines={1} style={type.bodyStrong}>{title}</Text>
          {!!subtitle && <Text numberOfLines={subtitleLines} style={type.caption}>{subtitle}</Text>}
          {progress !== undefined && <View style={styles.progress}><ProgressBar value={progress} tint={progressTint ?? color.positive} /></View>}
        </View>
        <View style={styles.right}>
          {right}
          {typeof rightSub === 'string' ? <Text numberOfLines={1} style={type.caption}>{rightSub}</Text> : rightSub}
        </View>
        {(href || onPress) && <Icon name={selected ? 'chevronDown' : 'forward'} size={13} tint={color.textMuted} />}
      </View>
    </View>
  );
  const row = href
    ? <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={title}>{({ pressed }) => body(pressed)}</Pressable></Link>
    : onPress
      ? <Pressable accessibilityRole="button" accessibilityLabel={title} aria-expanded={selected} onPress={onPress}>{({ pressed }) => body(pressed)}</Pressable>
      : body(false);
  if (!children) return row;
  return <View>{row}<View style={styles.inline}>{children}</View></View>;
}

/** Label and value rows of a detail panel, in a bordered group. */
export function DetailGroup({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <View style={styles.group}>
      {rows.map(([label, value], index) => (
        <View key={label} style={[styles.groupRow, index > 0 && styles.groupDivider]}>
          <Text style={[type.body, { color: color.textSecondary }]}>{label}</Text>
          {typeof value === 'string' ? <Text numberOfLines={1} style={[type.bodyStrong, styles.groupValue]}>{value}</Text> : value}
        </View>
      ))}
    </View>
  );
}

/** Heading of a detail panel: big icon, name and one line under it. */
export function DetailHead({ leading, title, subtitle, right }: { leading: ReactNode; title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <View style={styles.head}>
      {leading}
      <View style={styles.copy}>
        <Text accessibilityRole="header" numberOfLines={1} style={type.heading}>{title}</Text>
        {!!subtitle && <Text numberOfLines={1} style={type.caption}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

/** Upper-case group title above a block that is not a card (e.g. the people strip). */
export function GroupTitle({ children }: { children: string }) {
  return <Text accessibilityRole="header" style={styles.groupTitle}>{children}</Text>;
}

const styles = StyleSheet.create({
  summary: { gap: space.sm },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  summaryTotals: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.lg },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  pill: { borderRadius: radius.pill, paddingVertical: 2, paddingHorizontal: 8, alignSelf: 'flex-end' },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: 6, borderRadius: radius.row },
  leading: { width: 38, alignItems: 'center' },
  rowMain: { flex: 1, minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingRight: 8, minWidth: 0 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.borderStrong },
  copy: { flex: 1, gap: 2, minWidth: 0 },
  progress: { marginTop: 5, maxWidth: 220 },
  right: { alignItems: 'flex-end', gap: 3, maxWidth: '50%' },
  inline: { backgroundColor: color.surfaceInset, borderRadius: radius.inset, borderWidth: 1, borderColor: color.border,
    padding: 14, marginTop: space.xs, marginBottom: space.sm, gap: space.md },
  group: { borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, paddingHorizontal: 14 },
  groupRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, minHeight: 48 },
  groupDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  groupValue: { flexShrink: 1, textAlign: 'right' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  groupTitle: { ...type.label, textTransform: 'uppercase', letterSpacing: 0.5, marginLeft: 4 },
});
