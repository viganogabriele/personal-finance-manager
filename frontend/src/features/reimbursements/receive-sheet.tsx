import { randomUUID } from 'expo-crypto';
import { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { moneyFromMinorUnits, parseCurrencyCode, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { allocateRefund, openSharesOldestFirst } from '@/domain/ledger/reimbursements';
import { accountAppearance, lookups, movementVisual } from '@/features/insights/rows';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import { Amount, Button, Chip, IconBadge, PersonAvatar, Sheet } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { formatAmount, normalizeAmountInput, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

/** Reads what the user typed as a positive amount in minor units, or undefined while it is empty or not valid. */
function typedMinorUnits(text: string, language: 'it' | 'en', currency: CurrencyCode) {
  if (!text.trim()) return undefined;
  try {
    const units = parseMoney(normalizeAmountInput(text, language, currency), currency).minorUnits;
    return units > 0 ? units : undefined;
  } catch {
    return undefined;
  }
}

/**
 * "Ha pagato": money that comes back from a person. It is not income: it closes the open shares of that person from the oldest
 * expense on, raises the chosen account and leaves the expenses where they were. Shares can be skipped or added back by tapping them.
 * Without `personId` the user picks the person (only people who still owe something can be chosen).
 */
export function ReceiveSheet({ visible, onClose, snapshot, archive, personId, onSaved }: {
  visible: boolean;
  onClose: () => void;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  personId?: string;
  onSaved?: (message: string) => void;
}) {
  const { t, language } = useLanguage();
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const movements = useMemo(() => snapshot.entries.map(entry => entry.movement), [snapshot.entries]);
  const people = snapshot.reimbursements.people;
  const owing = useMemo(() => people.filter(person => snapshot.reimbursements.shares.some(share => share.person_id === person.id)
    && openCurrencies(movements, snapshot.reimbursements, person.id).length > 0), [people, snapshot.reimbursements, movements]);

  const [chosen, setChosen] = useState<string>();
  const [chosenCurrency, setChosenCurrency] = useState<CurrencyCode>();
  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState<string>();
  const [date, setDate] = useState(today);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [picking, setPicking] = useState<'account' | 'date'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const paymentId = useRef<string | undefined>(undefined);

  const preferredPerson = snapshot.preferences.reimbursement_person;
  const person = people.find(item => item.id === (personId ?? chosen))
    ?? (personId ? undefined : owing.find(item => item.id === preferredPerson) ?? owing[0]);
  const currencies = person ? openCurrencies(movements, snapshot.reimbursements, person.id) : [];
  const primary = snapshot.preferences.primary_currency;
  const currency = currencies.find(code => code === chosenCurrency) ?? currencies.find(code => code === primary) ?? currencies[0];
  const open = useMemo(() => person && currency ? openSharesOldestFirst(movements, snapshot.reimbursements, person.id, currency) : [],
    [movements, snapshot.reimbursements, person, currency]);
  const owed = open.reduce((sum, share) => sum + share.remaining, 0);

  const loanAccounts = new Set(snapshot.personalLoans.map(loan => loan.account_id));
  const accounts = snapshot.accounts.filter(account => !account.archived && account.currency === currency && !loanAccounts.has(account.id))
    .sort((a, b) => Number(b.type === 'asset') - Number(a.type === 'asset'));
  const account = accounts.find(item => item.id === accountId)
    ?? accounts.find(item => item.id === snapshot.preferences.default_account) ?? accounts[0];

  const amount = currency ? typedMinorUnits(amountText, language, currency) : undefined;
  const { portions, leftover } = allocateRefund(open.filter(share => !skipped.has(share.id)), amount ?? 0);
  const covered = new Map(portions.map(portion => [portion.shareId, portion.minorUnits]));
  const money = (minorUnits: number) => ({ currency: currency ?? 'EUR', minorUnits });
  const ready = !!person && !!currency && !!account && amount !== undefined && portions.length > 0 && leftover === 0 && !busy;

  function reset() {
    setAmountText('');
    setSkipped(new Set());
    setPicking(undefined);
    setError(undefined);
    paymentId.current = undefined;
  }

  function close() {
    reset();
    setChosen(undefined);
    setChosenCurrency(undefined);
    onClose();
  }

  function toggle(shareId: string) {
    setSkipped(previous => {
      const next = new Set(previous);
      if (!next.delete(shareId)) next.add(shareId);
      return next;
    });
  }

  async function save() {
    if (!ready || !person || !currency || !account || amount === undefined) return;
    setBusy(true);
    setError(undefined);
    try {
      paymentId.current ??= randomUUID();
      await archive.recordReimbursement({
        payment: {
          id: paymentId.current, accountId: account.id, date: parseAccountingDate(date),
          note: t('Rimborso da {0}', person.name), amount: moneyFromMinorUnits(amount, currency),
        },
        portions,
      });
      const message = t('{0} da {1}: registrato sul conto {2}.', formatAmount(moneyFromMinorUnits(amount, currency), language), person.name, account.name);
      reset();
      setChosen(undefined);
      onSaved?.(message);
      onClose();
    } catch {
      setError(t('Controlla che le quote non superino il residuo o l’accredito disponibile.'));
    } finally {
      setBusy(false);
    }
  }

  const look = account && accountAppearance(account);
  return (
    <Sheet visible={visible} onClose={close} title={person ? t('{0} ti ha dato', person.name) : t('Ha pagato')}>
      {!personId && owing.length > 1 && (
        <View style={styles.chips}>
          {owing.map(item => (
            <Chip key={item.id} label={item.name} selected={item.id === person?.id}
              onPress={() => { setChosen(item.id); setChosenCurrency(undefined); reset(); }} />
          ))}
        </View>
      )}
      {!person || !currency ? (
        <Text style={type.caption}>{t('Nessuno ti deve ancora un rimborso. Quando indichi chi ti rimborsa una spesa, lo trovi qui.')}</Text>
      ) : (
        <>
          <View style={styles.who}>
            <PersonAvatar name={person.name} tint={personColor(person)} size={30} />
            <Text style={[type.caption, { flex: 1 }]}>{t('Non è un’entrata: chiude le spese che ti doveva')}</Text>
          </View>
          {currencies.length > 1 && (
            <View style={styles.chips}>
              {currencies.map(code => <Chip key={code} label={code} selected={code === currency}
                onPress={() => { setChosenCurrency(code); reset(); }} />)}
            </View>
          )}
          <View style={styles.hero}>
            <TextInput accessibilityLabel={t('Importo ricevuto')} inputMode="decimal" autoFocus value={amountText}
              onChangeText={text => setAmountText(text)} placeholder={formatAmount(money(0), language)} placeholderTextColor={color.textMuted}
              onSubmitEditing={() => void save()} returnKeyType="done"
              style={[styles.heroInput, !amountText.trim() && { color: color.textMuted }]} />
            <Chip label={t('Tutto · {0}', formatAmount(money(owed), language))} onPress={() => setAmountText(formatAmount(money(owed), language).replace(/[^\d.,-]/g, '').trim())} />
          </View>
          <View style={styles.pair}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Sul conto')} accessibilityHint={account?.name} onPress={() => setPicking(picking === 'account' ? undefined : 'account')}
              style={[styles.tile, styles.accountTile, picking === 'account' && styles.tileOpen]}>
              <IconBadge icon={look?.icon ?? 'bank'} tint={look?.color ?? color.blue} size={34} />
              <View style={{ flex: 1 }}>
                <Text style={type.label}>{t('Sul conto')}</Text>
                <Text numberOfLines={1} style={type.bodyStrong}>{account?.name ?? t('Nessun conto')}</Text>
              </View>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Data')} accessibilityHint={shortDate(date, language)} onPress={() => setPicking(picking === 'date' ? undefined : 'date')}
              style={[styles.tile, picking === 'date' && styles.tileOpen]}>
              <IconBadge icon="calendar" tint={color.textSecondary} size={34} />
              <View style={{ flex: 1 }}>
                <Text style={type.label}>{t('Data')}</Text>
                <Text numberOfLines={1} style={type.bodyStrong}>{shortDate(date, language)}</Text>
              </View>
            </Pressable>
          </View>
          {picking === 'account' && (
            <View style={styles.chips}>
              {accounts.map(item => {
                const appearance = accountAppearance(item);
                return <Chip key={item.id} label={item.name} icon={appearance.icon} tint={appearance.color} selected={item.id === account?.id}
                  onPress={() => { setAccountId(item.id); setPicking(undefined); }} />;
              })}
            </View>
          )}
          {picking === 'date' && <DatePicker label={t('Data')} value={date} onChange={value => { setDate(value); setPicking(undefined); }} />}

          <Text style={[type.label, { marginTop: space.xs }]}>{t('Copre, dalla più vecchia')}</Text>
          <View style={styles.list}>
            {open.map((share, index) => {
              const expense = movements.find(item => item.id === share.expense_id);
              const take = covered.get(share.id) ?? 0;
              const full = take === share.remaining;
              const on = take > 0;
              const title = expense ? movementVisual(expense, lookup, t).title : t('Spesa');
              return (
                <Pressable key={share.id} accessibilityRole="checkbox" accessibilityLabel={title} accessibilityState={{ checked: on ? (full ? true : 'mixed') : false }}
                  onPress={() => toggle(share.id)} style={[styles.item, index > 0 && styles.itemDivider]}>
                  <View style={[styles.box, on && { borderColor: color.positive }, on && full && { backgroundColor: color.positive }]}>
                    {on && <Icon name={full ? 'check' : 'minus'} size={14} tint={full ? color.black : color.positive} />}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={[type.bodyStrong, !on && { color: color.textSecondary }]}>{title}</Text>
                    <Text numberOfLines={1} style={type.caption}>{shortDate(share.expenseDate, language)}</Text>
                  </View>
                  {on && !full
                    ? <Text numberOfLines={1} style={type.caption}>{t('{0} di {1}', formatAmount(money(take), language), formatAmount(money(share.remaining), language))}</Text>
                    : <Amount value={money(share.remaining)} size={15} style={!on && { color: color.textSecondary }} />}
                </Pressable>
              );
            })}
          </View>
          {leftover > 0 && amount !== undefined && (
            <Text accessibilityRole="alert" style={[type.caption, { color: color.warning }]}>
              {t('{0} non hanno una quota da chiudere: riduci l’importo o rimetti una spunta.', formatAmount(money(leftover), language))}
            </Text>
          )}
          {!!error && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{error}</Text>}
          <Button label={t('Registra rimborso')} icon="check" disabled={!ready} onPress={() => void save()} />
        </>
      )}
    </Sheet>
  );
}

function openCurrencies(movements: LedgerSnapshot['entries'][number]['movement'][], data: LedgerSnapshot['reimbursements'], personId: string): CurrencyCode[] {
  const codes = new Set<CurrencyCode>();
  for (const movement of movements) {
    if (movement.type === 'expense') codes.add(parseCurrencyCode(movement.amount.currency));
  }
  return [...codes].filter(code => openSharesOldestFirst(movements, data, personId, code).length > 0).sort();
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  hero: { alignItems: 'center', gap: space.sm },
  heroInput: { alignSelf: 'stretch', textAlign: 'center', fontFamily: font.semibold, fontSize: 44, letterSpacing: -1.2, color: color.text, minHeight: 64, outlineWidth: 0 },
  pair: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: 10, borderRadius: radius.row,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: 'transparent' },
  accountTile: { backgroundColor: withAlpha(color.blue, 0.18) },
  tileOpen: { borderColor: color.textSecondary },
  list: { borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset, maxHeight: 280, overflow: 'hidden' },
  item: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: 14, paddingVertical: 8 },
  itemDivider: { borderTopWidth: 1, borderTopColor: color.border },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: color.textMuted, alignItems: 'center', justifyContent: 'center' },
});
