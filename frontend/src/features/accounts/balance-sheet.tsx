import { useMemo, useRef, useState } from 'react';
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
import { Amount, Button, IconBadge, Segmented, Sheet } from '@/ui/components';
import { Icon } from '@/ui/icon';
import { normalizeAmountInput } from '@/ui/format';
import { SelectField } from '@/ui/picker';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

export type BalanceMode = 'expense' | 'income' | 'adjustment';

/**
 * Result of reading what the person typed: the real balance, or nothing while the text is not a valid amount.
 * A leading minus ("-120", "−120") means the account is in the red.
 */
export function readReportedBalance(text: string, language: 'it' | 'en', account: Pick<LedgerAccount, 'currency'>) {
  const trimmed = text.trim();
  if (!trimmed || /^[-−]$/.test(trimmed)) return undefined;
  const negative = /^[-−]/.test(trimmed);
  try {
    const value = parseMoney(normalizeAmountInput(trimmed.replace(/^[-−+]\s*/, ''), language, account.currency), account.currency);
    return moneyFromMinorUnits(negative ? -value.minorUnits : value.minorUnits, account.currency);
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
  const [mode, setMode] = useState<BalanceMode>();
  const [categoryId, setCategoryId] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);

  const reported = readReportedBalance(text, language, account);
  const difference = reported ? reported.minorUnits - current.minorUnits : 0;
  const allowed = allowedBalanceModes(difference);
  const choice = mode && allowed.includes(mode) ? mode : allowed[0];
  const categories = useMemo(() => snapshot.categories.filter(item => item.type === 'expense' && !item.archived), [snapshot.categories]);
  // "Altro" is only a starting point, found among the person's own categories; without it the expense has no category.
  const fallback = categories.find(item => item.name === t('Altro') || item.name === 'Altro' || item.name === 'Other')?.id ?? null;
  const category = categories.find(item => item.id === (categoryId === undefined ? fallback : categoryId));
  const decimals = currencyDecimals[account.currency];
  const invalid = !!text.trim() && !/^[-−]$/.test(text.trim()) && !reported;
  const tone = difference < 0 ? color.negative : color.positive;

  async function save() {
    if (!reported || !choice || saving.current) return;
    saving.current = true;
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
      saving.current = false;
      setBusy(false);
    }
  }

  // Only the two choices that fit the difference: record it (as an expense when money is missing, as an income when
  // there is more) or just correct the balance.
  const options: { value: BalanceMode; label: string; note: string }[] = [
    ...(difference < 0 ? [{ value: 'expense' as const, label: t('Spesa'), note: t('La differenza entra nelle analisi come spesa.') }] : []),
    ...(difference > 0 ? [{ value: 'income' as const, label: t('Entrata'), note: t('La differenza entra nelle analisi come entrata.') }] : []),
    { value: 'adjustment', label: t('Solo correzione'), note: t('Il saldo cambia, le analisi no.') },
  ];
  const chosen = options.find(option => option.value === choice);

  return (
    <Sheet visible={visible} onClose={onClose} title={t('Bilancio')}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.lg }} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <IconBadge icon={look.icon} tint={look.color} size={40} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={type.bodyStrong}>{t('Quanto c’è davvero su {0}?', account.name)}</Text>
            <Text style={type.caption}>{t('Scrivi il saldo che vedi in banca o nel portafoglio.')}</Text>
          </View>
        </View>
        <View style={styles.compare}>
          <View style={styles.compareCell}>
            <Text style={type.caption}>{t('Saldo registrato')}</Text>
            <Amount value={current} size={17} tone={current.minorUnits < 0 ? 'negative' : undefined} />
          </View>
          <Icon name="forward" size={14} tint={color.textMuted} />
          <View style={[styles.compareCell, { alignItems: 'flex-end' }]}>
            <Text style={type.caption}>{t('Differenza')}</Text>
            {reported && difference !== 0
              ? <Amount value={moneyFromMinorUnits(difference, account.currency)} signed size={17} tone={difference < 0 ? 'negative' : 'positive'} />
              : <Text style={[styles.compareEmpty]}>{reported ? t('Nessuna') : ' '}</Text>}
          </View>
        </View>
        <View style={[styles.entry, invalid && { borderColor: color.negative }, reported && difference !== 0 && { borderColor: withAlpha(tone, 0.6) }]}>
          <TextInput accessibilityLabel={t('Saldo vero')} value={text} onChangeText={setText} autoFocus inputMode="decimal"
            keyboardType="numbers-and-punctuation" selectTextOnFocus onSubmitEditing={() => void save()} placeholder={`0${decimals ? (language === 'it' ? ',' : '.') + '0'.repeat(decimals) : ''}`}
            placeholderTextColor={color.textMuted} style={styles.input} />
          <Text style={styles.currency}>{account.currency}</Text>
        </View>
        <Text style={[type.caption, { marginTop: -space.sm }, invalid && { color: color.negative }]}>
          {invalid ? t('Scrivi un importo valido, per esempio {0}.', `1${language === 'it' ? '.234,50' : ',234.50'}`)
            : t('Se il conto è in rosso, scrivi il meno davanti: {0}.', `-120${language === 'it' ? ',00' : '.00'}`)}
        </Text>
        {reported && difference === 0 && <Text style={[type.bodyStrong, { color: color.positive }]}>{t('Il saldo è già giusto: niente da registrare.')}</Text>}
        {reported && difference !== 0 && (
          <View style={{ gap: space.sm }}>
            <Text style={type.label}>{t('Come la registro?')}</Text>
            <Segmented value={choice ?? 'adjustment'} onChange={setMode} options={options.map(option => ({ value: option.value, label: option.label }))} />
            {!!chosen && <Text style={type.caption}>{chosen.note}</Text>}
            {choice === 'expense' && categories.length > 0 && (
              <SelectField label={t('Categoria')} value={category?.id} onChange={setCategoryId} options={categoryOptions(categories)} />
            )}
          </View>
        )}
        {failed && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>
          {t('Il saldo non è stato aggiornato. Controlla l’importo e riprova.')}</Text>}
        <Button label={t('Aggiorna saldo')} icon="check" disabled={busy || !reported || difference === 0} onPress={() => void save()} shortcut={t('Invio')} />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  compare: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceInset,
    borderWidth: 1, borderColor: color.border },
  compareCell: { flex: 1, minWidth: 0, gap: 2 },
  compareEmpty: { fontFamily: font.semibold, fontSize: 17, lineHeight: 23, color: color.textMuted },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 68, paddingHorizontal: space.lg, borderRadius: radius.inset,
    backgroundColor: color.surfaceInset, borderWidth: 1.5, borderColor: color.border },
  // Left-aligned: the cursor waits at the start of the field, where the first digit goes.
  input: { flex: 1, minWidth: 0, fontFamily: font.semibold, fontSize: 32, letterSpacing: -0.8, color: color.text, textAlign: 'left', paddingVertical: 8,
    borderWidth: 0, outlineStyle: 'none' as never, fontVariant: ['tabular-nums'] },
  currency: { fontFamily: font.semibold, fontSize: 18, color: color.textSecondary },
});
