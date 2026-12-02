import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Movement } from '@/domain/ledger/ledger';
import { moneyFromMinorUnits } from '@/domain/ledger/money';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import { Amount, IconBadge } from '@/ui/components';
import { formatAmount } from '@/ui/format';
import { Pill } from '@/ui/pill';
import { color, space, type } from '@/ui/theme';

import type { RefundStatus } from './movement-list';
import { movementVisual } from './rows';
import type { Lookups } from './rows';

function RefundPill({ status, currency }: { status: RefundStatus; currency: Parameters<typeof moneyFromMinorUnits>[1] }) {
  const { t, language } = useLanguage();
  const amount = formatAmount(moneyFromMinorUnits(Number(status.amount), currency), language);
  const single = status.people.length === 1 ? status.people[0] : undefined;
  const badge = single ? single.name.trim().charAt(0).toLocaleUpperCase() : String(status.people.length);
  if (status.state === 'returned') {
    return <Pill tint={color.positive} badge={badge} badgeTint={single ? personColor(single) : color.textSecondary} label={t('Restituito')} />;
  }
  return <Pill tint={color.warning} badge={badge}
    badgeTint={single ? personColor(single) : color.textSecondary}
    label={status.state === 'waiting' ? t('{0} da ricevere', amount) : t('{0} in attesa', amount)} />;
}

/** One movement of the day list: icon, title, account and tag, refund pill, signed amount. */
export function MovementListRow({ movement, tag, lookup, status, covers, accountId, selected, onSelect, first }: {
  movement: Movement; tag: string; lookup: Lookups; status: RefundStatus | null; covers: number;
  accountId?: string; selected?: boolean; onSelect?: () => void; first: boolean;
}) {
  const { t } = useLanguage();
  const visual = movementVisual(movement, lookup, t);
  const editable = movement.type !== 'opening' && movement.type !== 'adjustment';
  const account = movement.type === 'transfer' || movement.type === 'opening' || movement.type === 'adjustment'
    ? visual.subtitle : lookup.accounts.get(movement.accountId)?.name ?? '?';
  const note = [account, tag.trim() ? (tag.trim().startsWith('#') ? tag.trim() : `#${tag.trim()}`) : '',
    covers > 0 ? t(covers === 1 ? 'copre 1 spesa' : 'copre {0} spese', covers) : ''].filter(Boolean).join(' · ');
  const href = editable
    ? { pathname: '/movement' as const, params: { id: movement.id, origin: 'movements' } }
    : { pathname: '/account' as const, params: { id: movement.accountId } };

  let right;
  if (movement.type === 'transfer') {
    right = (
      <View style={{ alignItems: 'flex-end', gap: space.xs }}>
        {(!accountId || accountId === movement.fromAccountId) &&
          <Amount value={{ ...movement.fromAmount, minorUnits: -movement.fromAmount.minorUnits }} signed />}
        {(!accountId || accountId === movement.toAccountId) && <Amount value={movement.toAmount} signed tone="positive" />}
      </View>
    );
  } else {
    const value = movement.type === 'expense' ? { ...movement.amount, minorUnits: -movement.amount.minorUnits } : movement.amount;
    right = <Amount value={value} signed tone={value.minorUnits > 0 ? 'positive' : undefined} />;
  }
  const body = (pressed: boolean) => (
    <View style={[styles.row, !first && styles.divider, (pressed || selected) && { backgroundColor: color.surfacePressed }]}>
      <IconBadge icon={visual.icon} tint={visual.tint} />
      <View style={styles.copy}>
        <Text numberOfLines={1} style={type.bodyStrong}>{visual.title}</Text>
        <View style={styles.note}>
          <Text numberOfLines={1} style={[type.caption, { flexShrink: 1 }]}>{note}</Text>
          {movement.type === 'expense' && status && movement.amount.currency && <RefundPill status={status} currency={movement.amount.currency} />}
        </View>
      </View>
      {right}
    </View>
  );
  if (onSelect) {
    return <Pressable accessibilityRole="button" accessibilityLabel={visual.title} aria-pressed={selected} onPress={onSelect}>{({ pressed }) => body(pressed)}</Pressable>;
  }
  return <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={visual.title}>{({ pressed }) => body(pressed)}</Pressable></Link>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 64 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  copy: { flex: 1, gap: 3, minWidth: 0 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
});
