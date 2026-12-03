import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { merchantKey } from '@/domain/ledger/merchant-rule';
import type { MerchantRule } from '@/domain/ledger/merchant-rule';
import type { PaymentDraft } from '@/domain/ledger/payment-draft';
import type { Preferences, ReimbursementShareChoice } from '@/domain/ledger/preferences';
import { categoryLook } from '@/features/categories/appearance';
import { accountAppearance } from '@/features/insights/rows';
import { defaultRefundEntry, resolveRefundShares } from '@/features/quick-add/refund-split';
import type { RefundEntry, RefundMode } from '@/features/quick-add/refund-split';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import { Amount, Button, Card, Chip, IconBadge, PersonAvatar, Segmented } from '@/ui/components';
import { formatAmount, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, radius, space, type as typography } from '@/ui/theme';
import type { LedgerArchive } from './archive';

type ArchiveSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

/** What the owner chose on the card; the screen turns it into an expense (and a refund share). */
export type DraftConfirmation = {
  accountId: string;
  category: string;
  categoryId?: string;
  refund?: { personId: string; minorUnits: number };
};

/**
 * Confirmation card for one pending payment draft: merchant, big amount, account, category proposed by
 * `merchant_rules`, "Qualcuno ti rimborsa?", then Scarta · Modifica · Conferma.
 */
export function DraftCard({ draft, position, total, snapshot, rules, preferences, busy, onConfirm, onDiscard, onEdit }: {
  draft: PaymentDraft;
  position: number;
  total: number;
  snapshot: ArchiveSnapshot;
  rules: MerchantRule[];
  preferences: Preferences;
  busy: boolean;
  onConfirm: (choice: DraftConfirmation) => void;
  onDiscard: () => void;
  onEdit: () => void;
}) {
  const { t, language } = useLanguage();
  const { details } = draft;
  const amount = details.amount;
  const expenseCategories = snapshot.categories.filter(item => item.type === 'expense' && !item.archived);
  const rule = rules.find(item => item.merchant_key === merchantKey(details.merchant));
  const proposed = details.category.trim() || rule?.categoryName || '';
  const [chosenCategory, setChosenCategory] = useState<string>();
  const categoryName = chosenCategory ?? proposed;
  const category = expenseCategories.find(item => item.name === categoryName);
  const look = categoryLook(category, 'expense');
  const eligible = snapshot.accounts.filter(account => !account.archived && account.currency === amount?.currency);
  const [chosenAccount, setChosenAccount] = useState<string>();
  const accountId = chosenAccount ?? details.accountId ?? (eligible.length === 1 ? eligible[0].id : '');
  const account = snapshot.accounts.find(item => item.id === accountId);
  const [pickCategory, setPickCategory] = useState(false);
  const [refund, setRefund] = useState<RefundEntry>();
  const [pickPerson, setPickPerson] = useState(false);
  const people = snapshot.reimbursements.people;
  const person = people.find(item => item.id === refund?.personId);
  const share = amount && refund ? resolveRefundShares(amount.minorUnits, [refund], language, amount.currency)[0] : 0;
  const choice = preferences.reimbursement_share as ReimbursementShareChoice | undefined;

  function toggleRefund() {
    if (refund || pickPerson) { setRefund(undefined); setPickPerson(false); return; }
    const saved = people.find(item => item.id === preferences.reimbursement_person);
    if (saved) setRefund(defaultRefundEntry(saved.id, choice));
    else setPickPerson(true);
  }

  const subtitle = [account?.name, rule && !chosenCategory && !details.category.trim() ? t('come l’ultima volta') : undefined]
    .filter(Boolean).join(' · ');
  const refundModes: { value: RefundMode; label: string }[] = [{ value: 'all', label: t('Tutto') }, { value: 'half', label: t('Metà') }];
  const ready = !!amount && !!accountId && !busy;

  return (
    <Card>
      <Text style={typography.caption}>{t('Da confermare · {0} di {1}', String(position), String(total))}
        {details.date ? ` · ${shortDate(details.date, language)}` : ''}
        {draft.source === 'wallet' ? ' · Wallet' : ''}</Text>
      <View style={styles.hero}>
        <IconBadge icon={look.icon} tint={look.color} size={72} />
        <Text accessibilityRole="header" style={[typography.heading, styles.merchant]} numberOfLines={2}>
          {details.merchant || details.note || t('Spesa')}
        </Text>
        {amount ? <Amount value={amount} size={40} /> : <Text style={typography.body}>{t('Importo da completare')}</Text>}
        {!!subtitle && <Text style={typography.caption}>{subtitle}</Text>}
      </View>

      {!details.accountId && eligible.length > 1 && (
        <View style={styles.chips}>
          {eligible.map(item => {
            const appearance = accountAppearance(item);
            return <Chip key={item.id} label={item.name} icon={appearance.icon} tint={appearance.color}
              selected={accountId === item.id} onPress={() => setChosenAccount(item.id)} />;
          })}
        </View>
      )}

      <View style={styles.chips}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Categoria')} onPress={() => setPickCategory(open => !open)} style={styles.pill}>
          <Icon name={look.icon} size={15} tint={look.color} />
          <Text style={typography.bodyStrong} numberOfLines={1}>{categoryName || t('Categoria')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Qualcuno ti rimborsa?')}
          accessibilityState={{ selected: !!refund || pickPerson }} onPress={toggleRefund}
          style={[styles.pill, !!refund && { backgroundColor: color.positive, borderColor: color.positive }]}>
          <Icon name="people" size={15} tint={refund ? color.onSelected : color.textSecondary} />
          <Text style={[typography.bodyStrong, !!refund && { color: color.onSelected }]} numberOfLines={1}>
            {t('Qualcuno ti rimborsa?')}
          </Text>
        </Pressable>
      </View>

      {pickCategory && (
        <View style={styles.chips}>
          {expenseCategories.map(item => {
            const itemLook = categoryLook(item, 'expense');
            return <Chip key={item.id} label={item.name} icon={itemLook.icon} tint={itemLook.color} selected={item.name === categoryName}
              onPress={() => { setChosenCategory(item.name); setPickCategory(false); }} />;
          })}
        </View>
      )}

      {(pickPerson || refund) && (
        <View style={styles.refundBox}>
          {people.length === 0 && <Text style={typography.caption}>{t('Aggiungi una persona dal movimento per tenere traccia dei rimborsi.')}</Text>}
          <View style={styles.chips}>
            {people.map(item => (
              <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.name}
                accessibilityState={{ selected: refund?.personId === item.id }}
                onPress={() => { setRefund(current => ({ ...(current ?? defaultRefundEntry(item.id, choice)), personId: item.id })); setPickPerson(false); }}
                style={[styles.person, refund?.personId === item.id && styles.personOn]}>
                <PersonAvatar name={item.name} tint={personColor(item)} size={26} />
                <Text style={typography.bodyStrong}>{item.name}</Text>
              </Pressable>
            ))}
          </View>
          {refund && person && amount && (
            <>
              <Segmented value={refund.mode === 'half' ? 'half' : 'all'} options={refundModes}
                onChange={mode => setRefund({ ...refund, mode })} />
              <Text style={typography.caption}>
                {t('{0} ti restituisce {1}', person.name, formatAmount({ currency: amount.currency, minorUnits: share }, language))}
              </Text>
            </>
          )}
        </View>
      )}

      <View style={styles.actions}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Scarta')} disabled={busy} onPress={onDiscard} style={styles.square}>
          <Icon name="trash" size={20} tint={color.negative} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Modifica')} disabled={busy} onPress={onEdit} style={styles.square}>
          <Icon name="edit" size={20} tint={color.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Button label={t('Conferma')} icon="check" disabled={!ready} onPress={() => onConfirm({
            accountId, category: categoryName, categoryId: category?.id,
            refund: refund && share > 0 ? { personId: refund.personId, minorUnits: share } : undefined,
          })} />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  merchant: { textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, height: 44,
    borderRadius: radius.pill, backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border,
  },
  refundBox: { gap: space.md, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
  person: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, height: 40,
    borderRadius: radius.pill, borderWidth: 1, borderColor: color.border,
  },
  personOn: { borderColor: color.positive },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  square: { width: 52, height: 52, borderRadius: radius.inset, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
});
