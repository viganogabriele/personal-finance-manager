import type { ReactNode } from 'react';
import { View } from 'react-native';

import type { LedgerAccount, Movement } from '@/domain/ledger/ledger';
import { categoryLook } from '@/features/categories/appearance';
import { movementTags } from '@/features/insights/tags';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Amount, ListRow } from '@/ui/components';
import { shortDate } from '@/ui/format';
import { icons, type IconName } from '@/ui/icon';
import { color } from '@/ui/theme';

export function accountAppearance(account: Pick<LedgerAccount, 'name' | 'type' | 'icon' | 'color'>): { icon: IconName; color: string } {
  if (account.icon && Object.hasOwn(icons, account.icon)) return { icon: account.icon as IconName, color: account.color ?? color.blue };
  const name = account.name.toLocaleLowerCase('it');
  if (/contant|cash|portafogl/.test(name)) return { icon: 'money', color: color.positive };
  if (/risparm|saving|deposit/.test(name)) return { icon: 'savings', color: color.purple };
  if (/invest|broker|titoli|etf/.test(name)) return { icon: 'chartUp', color: color.warning };
  if (account.type === 'liability' || /carta|card|credit/.test(name)) return { icon: 'balance', color: color.orange };
  return { icon: 'bank', color: color.blue };
}

export type Lookups = {
  accounts: Map<string, LedgerAccount>;
  categories: Map<string, { id: string; name: string; type: 'expense' | 'income' }>;
};

export function lookups(snapshot: LedgerSnapshot): Lookups {
  return {
    accounts: new Map(snapshot.accounts.map(account => [account.id, account])),
    categories: new Map(snapshot.categories.map(category => [category.id, category])),
  };
}

type MovementVisual = {
  icon: IconName; tint: string; title: string; subtitle: string;
  category: { id: string; name: string; type: 'expense' | 'income' } | undefined;
  /** A movement split across categories (P7-02): one icon per part, side by side, and "3 categorie". */
  icons?: { icon: IconName; tint: string }[];
  /** The category column: its name, or "3 categorie" for a split. */
  categoryText?: string;
};

export function movementVisual(movement: Movement, { accounts, categories }: Lookups, t: (text: string, ...values: string[]) => string): MovementVisual {
  if (movement.type === 'transfer') {
    const from = accounts.get(movement.fromAccountId)?.name ?? '?';
    const to = accounts.get(movement.toAccountId)?.name ?? '?';
    return { icon: 'transfer' as IconName, tint: color.textSecondary, title: movement.note?.trim() || t('Trasferimento'),
      subtitle: `${from} → ${to}`, category: undefined };
  }
  const account = accounts.get(movement.accountId)?.name ?? '?';
  if (movement.type === 'opening' || movement.type === 'adjustment') {
    return { icon: 'balance' as IconName, tint: color.textSecondary, title: t(movement.type === 'opening' ? 'Saldo iniziale' : 'Rettifica'),
      subtitle: account, category: undefined };
  }
  const flow = movement as Extract<Movement, { type: 'expense' | 'income' }>;
  const category = flow.categoryId ? categories.get(flow.categoryId) : undefined;
  const look = categoryLook(category, flow.type);
  const parts = flow.categoryParts ?? [];
  if (parts.length > 1) {
    // Split across categories (P7-02): the icons side by side and "3 categorie".
    const icons = parts.map(part => {
      const partLook = categoryLook(categories.get(part.categoryId), flow.type);
      return { icon: partLook.icon, tint: partLook.color };
    });
    const count = t('{0} categorie', String(parts.length));
    return { icon: look.icon, tint: look.color, icons, categoryText: count, title: movement.note?.trim() || count,
      subtitle: movement.note?.trim() ? `${count}, ${account}` : account, category };
  }
  return { icon: look.icon, tint: look.color, categoryText: category?.name, title: movement.note?.trim() || category?.name || t(flow.type === 'income' ? 'Entrata' : 'Spesa'),
    subtitle: movement.note?.trim() && category ? `${category.name}, ${account}` : account, category };
}

/**
 * One movement in a list. Income is green with "+", expenses red with "−", transfers neutral (from → to): the sign
 * and the colour tell the direction at a glance (owner's request, 4 Dec 2026). Title = note or category; subtitle =
 * category · account, then the optional tag and extra text.
 */
export function MovementRow({ movement, lookup, showDate = true, accountId, selected, onSelect, onLongPress, badge, subtitleSuffix, flat, tag }: {
  movement: Movement; lookup: Lookups; showDate?: boolean; accountId?: string; selected?: boolean; onSelect?: () => void; onLongPress?: () => void;
  badge?: ReactNode; subtitleSuffix?: string; flat?: boolean;
  /** The movement's tag, shown as "#tag" in the subtitle. */
  tag?: string;
}) {
  const { t, language } = useLanguage();
  const visual = movementVisual(movement, lookup, t);
  const editable = movement.type !== 'opening' && movement.type !== 'adjustment';
  const href = editable
    ? { pathname: '/movement' as const, params: { id: movement.id } }
    : { pathname: '/account' as const, params: { id: movement.accountId } };
  let right;
  if (movement.type === 'transfer') {
    const outgoing = { ...movement.fromAmount, minorUnits: -movement.fromAmount.minorUnits };
    const sameMoney = movement.fromAmount.currency === movement.toAmount.currency && movement.fromAmount.minorUnits === movement.toAmount.minorUnits;
    right = (
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {/* Inside one account the transfer has a direction; in the full list it is one neutral amount (two if the currency changes). */}
        {accountId === movement.fromAccountId && <Amount value={outgoing} signed />}
        {accountId === movement.toAccountId && <Amount value={movement.toAmount} signed />}
        {!accountId || (accountId !== movement.fromAccountId && accountId !== movement.toAccountId) ? (
          <>
            <Amount value={movement.fromAmount} />
            {!sameMoney && <Amount value={movement.toAmount} size={12.5} style={{ color: color.textSecondary }} />}
          </>
        ) : null}
      </View>
    );
  } else {
    const value = movement.type === 'expense' ? { ...movement.amount, minorUnits: -movement.amount.minorUnits } : movement.amount;
    const tone = movement.type === 'expense' ? 'negative' : movement.type === 'income' ? 'positive' : undefined;
    right = <Amount value={value} signed tone={tone} />;
  }
  const tagLabel = tag?.trim() ? movementTags(tag).map(item => `#${item.label}`).join(' ') : '';
  const subtitle = [visual.subtitle, tagLabel, subtitleSuffix ?? ''].filter(Boolean).join(', ');
  return (
    <ListRow icon={visual.icon} icons={visual.icons} tint={visual.tint} title={visual.title} subtitle={subtitle} subtitleExtra={badge} flat={flat}
      href={onSelect ? undefined : href} onPress={onSelect} onLongPress={onLongPress} selected={selected}
      right={right} rightSub={showDate ? shortDate(movement.date, language) : undefined} />
  );
}
