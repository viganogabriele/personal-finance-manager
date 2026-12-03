import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { calculateBalances } from '@/domain/ledger/ledger';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { currencyDecimals, moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import { accountAppearance } from '@/features/insights/rows';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import { categoryOptions } from '@/features/pickers/options';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Amount, Button, Chip, ChoiceRow, IconBadge, Sheet } from '@/ui/components';
import { formatAmount, normalizeAmountInput } from '@/ui/format';
import { SelectField } from '@/ui/picker';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

export type BalanceMode = 'expense' | 'income' | 'adjustment';

/** Result of reading what the person typed: the real balance, or nothing while the text is not a valid amount. */
export function readReportedBalance(text: string, language: 'it' | 'en', account: Pick<LedgerAccount, 'currency'>, negative: boolean) {
  if (!text.trim()) return undefined;
  try {
    const value = parseMoney(normalizeAmountInput(text, language, account.currency), account.currency);
    return moneyFromMinorUnits(negative && value.minorUnits > 0 ? -value.minorUnits : value.minorUnits, account.currency);
  } catch {
    return undefined;
  }
}

/** The kinds of movement that can absorb a difference: a loss only fits an expense, a gain only an income. */
export function allowedBalanceModes(difference: number): BalanceMode[] {
  return difference < 0 ? ['expense', 'adjustment'] : difference > 0 ? ['income', 'adjustment'] : [];
}

/**
 * "Bilancio": the person writes the balance they really have, Quadra shows the difference and books it as an
 * expense, an income or a correction that stays out of the analysis. Whatever is chosen, the account ends exactly
 * on the written balance.
 */
export function BalanceSheet({ visible, onClose, account, snapshot, archive, onDone }: {
  visible: boolean;
  onClose: () => void;
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  onDone: () => Promise<void>;
}) {
  const { t, language } = useLanguage();
  const look = accountAppearance(account);
  // The balance of today: what the bank shows does not include movements already written for later dates (V2-13 B08).
  const current = useMemo(() => {
    const day = today();
    return calculateBalances(snapshot.accounts, snapshot.entries.map(entry => entry.movement).filter(movement => movement.date <= day))
      .get(account.id) ?? moneyFromMinorUnits(0, account.currency);
  }, [snapshot, account.id, account.currency]);
  const [text, setText] = useState('');
  const [negative, setNegative] = useState(current.minorUnits < 0);
  const [mode, setMode] = useState<BalanceMode>();
  const [categoryId, setCategoryId] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const reported = readReportedBalance(text, language, account, negative);
  const difference = reported ? reported.minorUnits - current.minorUnits : 0;
  const allowed = allowedBalanceModes(difference);
  const choice = mode && allowed.includes(mode) ? mode : allowed[0];
  const categories = useMemo(() => snapshot.categories.filter(item => item.type === 'expense' && !item.archived), [snapshot.categories]);
  // "Altro" is only a starting point, found among the person's own categories; without it the expense has no category.
  const fallback = categories.find(item => item.name === t('Altro') || item.name === 'Altro' || item.name === 'Other')?.id ?? null;
  const category = categories.find(item => item.id === (categoryId === undefined ? fallback : categoryId));
  const decimals = currencyDecimals[account.currency];
  const invalid = !!text.trim() && !reported;

  async function save() {
    if (!reported || !choice || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await archive.balanceAccount({
        accountId: account.id, reported, expectedBalance: current.minorUnits, date: today(), mode: choice,
        categoryName: choice === 'expense' ? category?.name : undefined,
      });
      setText('');
      setMode(undefined);
      await onDone();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const options: { value: BalanceMode; title: string; subtitle: string }[] = [
    { value: 'expense', title: t('Registra come spesa'),
      subtitle: category ? t('Categoria {0} · appare nelle analisi', category.name) : t('Senza categoria · appare nelle analisi') },
    { value: 'income', title: t('Registra come entrata'), subtitle: t('Solo se il saldo vero è più alto') },
    { value: 'adjustment', title: t('Non registrare'), subtitle: t('Correggi il saldo senza toccare le analisi') },
  ];

  return (
    <Sheet visible={visible} onClose={onClose} title={t('Bilancio')}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.md }} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <IconBadge icon={look.icon} tint={look.color} size={36} />
          <Text style={[type.caption, { flex: 1 }]}>{t('Quanto c’è davvero su {0}?', account.name)}</Text>
        </View>
        <Text style={[type.caption, { textAlign: 'center' }]}>{t('In Quadra: {0}', formatAmount(current, language))}</Text>
        <View style={styles.entry}>
          <TextInput accessibilityLabel={t('Saldo vero')} value={text} onChangeText={setText} autoFocus inputMode="decimal"
            keyboardType="decimal-pad" selectTextOnFocus placeholder={`0${decimals ? (language === 'it' ? ',' : '.') + '0'.repeat(decimals) : ''}`}
            placeholderTextColor={color.textMuted} style={styles.input} />
          <Text style={styles.currency}>{account.currency}</Text>
        </View>
        <View style={styles.signRow}>
          <Chip label={t('Saldo in negativo')} selected={negative} onPress={() => setNegative(!negative)} />
        </View>
        {invalid && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative, textAlign: 'center' }]}>
          {t('Scrivi un importo valido, per esempio {0}.', `1${language === 'it' ? '.234,50' : ',234.50'}`)}</Text>}
        {reported && difference === 0 && <Text style={[type.caption, { textAlign: 'center' }]}>{t('Il saldo è già giusto: niente da registrare.')}</Text>}
        {reported && difference !== 0 && (
          <View style={[styles.pill, { backgroundColor: withAlpha(difference < 0 ? color.negative : color.positive, 0.16) }]}>
            <Text style={[type.bodyStrong, { color: difference < 0 ? color.negative : color.positive }]}>{t('Differenza')} </Text>
            <Amount value={moneyFromMinorUnits(difference, account.currency)} signed size={15} dim={false}
              tone={difference < 0 ? 'negative' : 'positive'} />
          </View>
        )}
        {reported && difference !== 0 && (
          <>
            <View style={styles.options}>
              {options.map((option, index) => {
                const enabled = allowed.includes(option.value);
                return (
                  <View key={option.value} style={[!enabled && { opacity: 0.4 }, index > 0 && styles.separator]}>
                    <ChoiceRow title={option.title} subtitle={option.subtitle} selected={enabled && choice === option.value}
                      onPress={() => enabled && setMode(option.value)} />
                  </View>
                );
              })}
            </View>
            {choice === 'expense' && categories.length > 0 && (
              <SelectField label={t('Categoria')} value={category?.id} onChange={setCategoryId} options={categoryOptions(categories)} />
            )}
          </>
        )}
        {failed && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>
          {t('Il saldo non è stato aggiornato. Controlla l’importo e riprova.')}</Text>}
        <Button label={t('Aggiorna saldo')} icon="check" disabled={busy || !reported || difference === 0} onPress={() => void save()} />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  entry: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: space.sm },
  input: { fontFamily: font.semibold, fontSize: 40, letterSpacing: -1, color: color.text, textAlign: 'center', width: 190, paddingVertical: 4, borderWidth: 0, outlineStyle: 'none' as never },
  currency: { fontFamily: font.semibold, fontSize: 22, color: color.textSecondary },
  signRow: { flexDirection: 'row', justifyContent: 'center' },
  pill: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 8 },
  options: { backgroundColor: color.surfaceInset, borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, overflow: 'hidden' },
  separator: { borderTopWidth: 1, borderTopColor: color.border },
});
