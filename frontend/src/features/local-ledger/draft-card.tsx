import { useState } from 'react';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { merchantKey } from '@/domain/ledger/merchant-rule';
import type { MerchantRule } from '@/domain/ledger/merchant-rule';
import type { PaymentDraft } from '@/domain/ledger/payment-draft';
import type { Preferences, ReimbursementShareChoice } from '@/domain/ledger/preferences';
import { categoryLook } from '@/features/categories/appearance';
import { accountAppearance } from '@/features/insights/rows';
import { accountOptions, categoryOptions } from '@/features/pickers/options';
import { defaultRefundEntry, resolveRefundShares } from '@/features/quick-add/refund-split';
import type { RefundEntry, RefundMode } from '@/features/quick-add/refund-split';
import { personColor } from '@/features/preferences/person-appearance';
import { ReceiptImage } from '@/features/receipts/review';
import { useLanguage } from '@/i18n/use-language';
import { Amount, Button, Card, IconBadge, PersonAvatar, Segmented, Confirmed } from '@/ui/components';
import { formatAmount, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { Picker, usePickerAnchor } from '@/ui/picker';
import { color, font, radius, space, type as typography, withAlpha } from '@/ui/theme';
import type { LedgerArchive } from './archive';

type ArchiveSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

/** What the owner chose on the card; the screen turns it into an expense (and a refund share). */
export type DraftConfirmation = {
  accountId: string;
  category: string;
  categoryId?: string;
  refund?: { personId: string; minorUnits: number };
};

const sourceLabels: Record<PaymentDraft['source'], string> = { wallet: 'Wallet', receipt: 'Scontrino', manual: 'Bozza' };

/**
 * Quick confirmation card for one pending payment draft (Movimenti and Da rivedere): merchant and amount on one line,
 * then the account, the category proposed by `merchant_rules` and "Rimborso" as pills, then Scarta · Modifica · Conferma.
 * Confirming takes one tap when the proposal is right; Modifica opens the full review.
 */
export function DraftCard({ draft, snapshot, rules, preferences, busy, photo, onConfirm, onDiscard, onEdit }: {
  draft: PaymentDraft;
  snapshot: ArchiveSnapshot;
  rules: MerchantRule[];
  preferences: Preferences;
  busy: boolean;
  photo?: string;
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
  const categoryPicker = usePickerAnchor();
  const accountPicker = usePickerAnchor();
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

  const title = details.merchant || details.note || t('Spesa');
  const meta = [details.date ? shortDate(details.date, language) : undefined, t(sourceLabels[draft.source]),
    rule && !chosenCategory && !details.category.trim() ? t('come l’ultima volta') : undefined].filter(Boolean).join(', ');
  const refundModes: { value: RefundMode; label: string }[] = [{ value: 'all', label: t('Tutto') }, { value: 'half', label: t('Metà') }];
  const ready = !!amount && eligible.some(item => item.id === accountId) && !busy;
  const accountLook = account ? accountAppearance(account) : undefined;
  // Narrow cards (phone) keep the three pills on one line: "Rimborso" becomes its icon.
  const [width, setWidth] = useState(0);
  const roomy = width >= 400;

  return (
    <Card style={styles.card}>
      {photo && <ReceiptImage uri={photo} height={120} />}
      <View style={styles.head} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        <IconBadge icon={look.icon} tint={look.color} size={44} />
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={typography.bodyStrong} numberOfLines={1}>{title}</Text>
          <Text style={typography.caption} numberOfLines={1}>{meta}</Text>
        </View>
        {amount
          ? <Amount value={{ ...amount, minorUnits: -amount.minorUnits }} signed size={20} dimDecimals />
          : <Text style={styles.missing}>{t('Importo da completare')}</Text>}
      </View>

      <View style={styles.pills}>
        {eligible.length > 0 && (
          <Pill pickerRef={accountPicker.ref} label={`${t('Conto di addebito')}: ${account?.name ?? t('Scegli un conto')}`}
            icon={accountLook?.icon ?? 'wallet'} tint={accountLook?.color} text={account?.name ?? t('Scegli un conto')}
            warn={!account} onPress={accountPicker.open} disabled={busy} />
        )}
        <Pill pickerRef={categoryPicker.ref} label={t('Categoria')} icon={look.icon} tint={look.color}
          text={categoryName || t('Categoria')} onPress={categoryPicker.open} disabled={busy} />
        <Pill label={t('Qualcuno ti rimborsa?')} icon="people" text={roomy ? t('Rimborso') : ''} selected={!!refund || pickPerson}
          onPress={toggleRefund} disabled={busy} />
      </View>

      <Picker visible={accountPicker.visible} onClose={accountPicker.close} anchor={accountPicker.anchor} title={t('Conto di addebito')}
        value={accountId} options={accountOptions(eligible, { balances: snapshot.balances })} onChange={setChosenAccount} />
      <Picker visible={categoryPicker.visible} onClose={categoryPicker.close} anchor={categoryPicker.anchor} title={t('Categoria')}
        value={category?.id} options={categoryOptions(expenseCategories)}
        onChange={id => setChosenCategory(expenseCategories.find(item => item.id === id)?.name)} />

      {(pickPerson || refund) && (
        <View style={styles.refundBox}>
          {people.length === 0 && <Text style={typography.caption}>{t('Aggiungi una persona dal movimento per tenere traccia dei rimborsi.')}</Text>}
          <View style={styles.pills}>
            {people.map(item => (
              <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.name}
                accessibilityState={{ selected: refund?.personId === item.id }}
                onPress={() => { setRefund(current => ({ ...(current ?? defaultRefundEntry(item.id, choice)), personId: item.id })); setPickPerson(false); }}
                style={[styles.person, refund?.personId === item.id && styles.personOn]}>
                <PersonAvatar name={item.name} tint={personColor(item)} size={24} />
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
        <Confirmed title={t('Scartare questa bozza?')} body={t('Il pagamento non viene registrato e sparisce da qui.')} confirmLabel={t('Scarta')} onConfirm={onDiscard}>
          {ask => (
            <Pressable accessibilityRole="button" accessibilityLabel={t('Scarta')} disabled={busy} onPress={ask}
              style={({ pressed, hovered }) => [styles.square, (pressed || hovered) && styles.squareHover]}>
              <Icon name="trash" size={18} tint={color.negative} />
            </Pressable>
          )}
        </Confirmed>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Modifica')} disabled={busy} onPress={onEdit}
          style={({ pressed, hovered }) => [styles.square, (pressed || hovered) && styles.squareHover]}>
          <Icon name="edit" size={18} tint={color.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Button label={t('Conferma')} icon="check" compact disabled={!ready} onPress={() => onConfirm({
            accountId, category: categoryName, categoryId: category?.id,
            refund: refund && share > 0 ? { personId: refund.personId, minorUnits: share } : undefined,
          })} />
        </View>
      </View>
    </Card>
  );
}

/** Small pill that opens a choice: icon in its colour, the current value and ▾. */
function Pill({ label, icon, tint, text, onPress, selected, warn, disabled, pickerRef }: {
  label: string; icon: IconName; tint?: string; text: string; onPress: () => void; selected?: boolean; warn?: boolean; disabled?: boolean;
  pickerRef?: Ref<ComponentRef<typeof View>>;
}): ReactNode {
  const ink = selected ? color.onSelected : warn ? color.warning : color.text;
  return (
    <Pressable ref={pickerRef} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }}
      disabled={disabled} onPress={onPress} hitSlop={2}
      style={({ pressed, hovered }) => [styles.pill, (pressed || hovered) && !selected && styles.pillHover, selected && styles.pillOn,
        warn && { borderColor: withAlpha(color.warning, 0.5) }]}>
      <Icon name={icon} size={14} tint={selected ? color.onSelected : tint ?? color.textSecondary} />
      {!!text && <Text style={[styles.pillText, { color: ink }]} numberOfLines={1}>{text}</Text>}
      {!selected && !!text && <Icon name="chevronDown" size={11} tint={color.textSecondary} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  missing: { fontFamily: font.medium, fontSize: 13, color: color.warning },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, height: 36, maxWidth: '100%',
    borderRadius: radius.pill, backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: 'transparent',
  },
  pillHover: { backgroundColor: color.surfacePressed },
  pillOn: { backgroundColor: color.selected },
  pillText: { fontFamily: font.semibold, fontSize: 13.5, flexShrink: 1 },
  refundBox: { gap: space.md, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
  person: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, height: 40,
    borderRadius: radius.pill, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface,
  },
  personOn: { borderColor: color.positive },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  square: { width: 44, height: 44, borderRadius: radius.button, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  squareHover: { backgroundColor: color.surfacePressed },
});
