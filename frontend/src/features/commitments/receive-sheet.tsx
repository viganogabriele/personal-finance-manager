import { randomUUID } from 'expo-crypto';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { currencyDecimals, moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { accountAppearance } from '@/features/insights/rows';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import { accountOptions } from '@/features/pickers/options';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import { minorUnitsToDecimal } from '@/features/quick-add/calculator';
import { Amount, Button, ChoiceRow, IconBadge, PersonAvatar, Segmented, Sheet } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { dayLabel, formatAmount, normalizeAmountInput, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

import { allocateReceipt, personPage } from './person';

function readUnits(text: string, language: 'it' | 'en', currency: CurrencyCode) {
  if (!text.trim()) return undefined;
  try {
    const units = parseMoney(normalizeAmountInput(text, language, currency), currency).minorUnits;
    return units > 0 ? units : undefined;
  } catch {
    return undefined;
  }
}

/**
 * "Ha pagato": the person gave back some money. It is not income: it lands on the chosen account and closes the
 * open shares, oldest first. The ticks can be changed and each amount edited before saving.
 */
export function ReceiveSheet({ visible, onClose, snapshot, archive, personId: fixedPerson, onDone }: {
  visible: boolean;
  onClose: () => void;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  /** Fixed on the person page; without it the sheet first asks who paid (only people who owe something). */
  personId?: string;
  onDone: () => Promise<void> | void;
}) {
  const { t, language } = useLanguage();
  const day = today();
  const owing = useMemo(() => snapshot.reimbursements.people.filter(person =>
    personPage(snapshot, person.id, parseAccountingDate(day)).open.length > 0), [snapshot, day]);
  const [chosen, setChosen] = useState<string>();
  const personId = fixedPerson ?? chosen ?? (owing.length === 1 ? owing[0].id : undefined);
  const person = snapshot.reimbursements.people.find(item => item.id === personId);
  const page = useMemo(() => person ? personPage(snapshot, person.id, parseAccountingDate(day)) : undefined, [snapshot, person, day]);

  const [currencyChoice, setCurrencyChoice] = useState<CurrencyCode>();
  const currencies = [...new Set(page?.open.map(share => share.currency) ?? [])].sort();
  const currency = currencyChoice && currencies.includes(currencyChoice) ? currencyChoice : currencies[0] ?? 'EUR';
  const [text, setText] = useState('');
  const [accountChoice, setAccountChoice] = useState<string>();
  const [date, setDate] = useState(day);
  const [panel, setPanel] = useState<'account' | 'date'>();
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const paymentId = useRef<string>(undefined);

  const accounts = snapshot.accounts.filter(account => !account.archived && account.currency === currency
    && !snapshot.personalLoans.some(loan => loan.account_id === account.id))
    .sort((a, b) => Number(a.type === 'liability') - Number(b.type === 'liability'));
  const account = accounts.find(item => item.id === accountChoice) ?? accounts[0];
  const look = account && accountAppearance(account);
  const shares = (page?.open ?? []).filter(share => share.currency === currency)
    .map(share => ({ id: share.id, date: share.expense.date as string, remaining: share.remaining, share }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const total = readUnits(text, language, currency) ?? 0;
  const pinned = new Map<string, number>();
  for (const [id, value] of Object.entries(edits)) {
    const units = readUnits(value, language, currency);
    if (units !== undefined) pinned.set(id, units);
  }
  const { portions, unassigned } = allocateReceipt(total, shares, selected, pinned);
  const invalid = !!text.trim() && !total;
  const given = [...portions.values()].reduce((sum, units) => sum + units, 0);
  const canSave = !busy && !!account && total > 0 && unassigned === 0 && given === total;

  function toggle(id: string) {
    const next = new Set(selected ?? portions.keys());
    if (next.has(id)) {
      next.delete(id);
      setEdits(({ [id]: _, ...rest }) => rest);
    } else next.add(id);
    setSelected(next);
  }

  function close() {
    setText('');
    setSelected(null);
    setEdits({});
    setPanel(undefined);
    setFailed(false);
    setChosen(undefined);
    paymentId.current = undefined;
    onClose();
  }

  const saving = useRef(false);

  async function save() {
    if (!canSave || !account || !person || saving.current) return;
    saving.current = true;
    setBusy(true);
    setFailed(false);
    try {
      paymentId.current ??= randomUUID();
      await archive.recordReimbursement({
        payment: { id: paymentId.current, accountId: account.id, date: parseAccountingDate(date),
          note: t('Rimborso da {0}', person.name), amount: moneyFromMinorUnits(total, currency) },
        portions: [...portions].map(([shareId, minorUnits]) => ({ shareId, minorUnits })),
      });
      close();
      await onDone();
    } catch {
      setFailed(true);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const decimals = currencyDecimals[currency];
  const money = (minorUnits: number) => moneyFromMinorUnits(minorUnits, currency);
  return (
    <Sheet visible={visible} onClose={close} title={person ? undefined : t('Chi ti ha rimborsato?')}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.md }} showsVerticalScrollIndicator={false}>
        {!person ? (
          owing.length === 0 ? <Text style={type.caption}>{t('Nessuno ti deve dei soldi per ora.')}</Text> : (
            <View style={styles.list}>
              {owing.map(item => (
                <ChoiceRow key={item.id} title={item.name} selected={false} onPress={() => setChosen(item.id)}
                  leading={<PersonAvatar name={item.name} tint={personColor(item)} size={36} />} />
              ))}
            </View>
          )
        ) : (
          <>
            <View style={styles.head}>
              <PersonAvatar name={person.name} tint={personColor(person)} size={36} />
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={type.heading}>{t('{0} ti ha dato', person.name)}</Text>
                <Text style={type.caption}>{t('Non è un’entrata: chiude le spese che ti doveva')}</Text>
              </View>
            </View>
            <View style={styles.entry}>
              <TextInput accessibilityLabel={t('Importo ricevuto')} value={text} onChangeText={setText} autoFocus inputMode="decimal"
                keyboardType="decimal-pad" selectTextOnFocus placeholder={`0${decimals ? (language === 'it' ? ',' : '.') + '0'.repeat(decimals) : ''}`}
                placeholderTextColor={color.textMuted} style={styles.input} />
              <Text style={styles.currency}>{currency}</Text>
            </View>
            {currencies.length > 1 && (
              <Segmented value={currency} options={currencies.map(code => ({ value: code, label: code }))}
                onChange={code => { setCurrencyChoice(code as CurrencyCode); setAccountChoice(undefined); setSelected(null); setEdits({}); }} />
            )}
            {invalid && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative, textAlign: 'center' }]}>
              {t('Scrivi un importo valido, per esempio {0}.', `500${language === 'it' ? ',00' : '.00'}`)}</Text>}

            <View style={styles.tiles}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Sul conto')} onPress={() => setPanel(panel === 'account' ? undefined : 'account')}
                style={[styles.tile, styles.tileAccount, panel === 'account' && styles.tileOpen]}>
                {look && <IconBadge icon={look.icon} tint={look.color} size={34} />}
                <View style={{ flex: 1 }}>
                  <Text style={type.caption}>{t('Sul conto')}</Text>
                  <Text numberOfLines={1} style={type.bodyStrong}>{account?.name ?? '?'}</Text>
                </View>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Data')} onPress={() => setPanel(panel === 'date' ? undefined : 'date')}
                style={[styles.tile, panel === 'date' && styles.tileOpen]}>
                <IconBadge icon="calendar" tint={color.textSecondary} size={34} />
                <View style={{ flex: 1 }}>
                  <Text style={type.caption}>{t('Data')}</Text>
                  <Text numberOfLines={1} style={type.bodyStrong}>{date === day ? t('Oggi') : dayLabel(date, language)}</Text>
                </View>
              </Pressable>
            </View>
            {panel === 'account' && (
              <View style={styles.list}>
                {accountOptions(accounts, { balances: snapshot.balances }).map(option => (
                  <ChoiceRow key={option.value} title={option.label} subtitle={option.subtitle} icon={option.icon} tint={option.tint}
                    selected={option.value === account?.id} onPress={() => { setAccountChoice(option.value); setPanel(undefined); }} />
                ))}
                {accounts.length === 0 && <Text style={type.caption}>{t('Nessun conto attivo in {0}.', currency)}</Text>}
              </View>
            )}
            {panel === 'date' && <DatePicker label={t('Data')} value={date} max={day} onChange={value => { setDate(value); setPanel(undefined); }} />}

            <Text style={[type.label, { marginTop: space.xs }]}>{t('Copre, dalla più vecchia')}</Text>
            <View style={styles.list}>
              {shares.map(({ share }, index) => {
                const units = portions.get(share.id) ?? 0;
                const on = units > 0 || !!selected?.has(share.id);
                const partial = on && units < share.remaining;
                const label = share.expense.note?.trim() || t('Spesa');
                return (
                  <View key={share.id} style={[styles.shareRow, index > 0 && styles.separator]}>
                    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: on }}
                      onPress={() => toggle(share.id)} style={styles.shareMain}>
                      <View style={[styles.box, on && styles.boxOn, partial && styles.boxPartial]}>
                        {on && (partial ? <View style={styles.dash} /> : <Icon name="check" size={14} tint={color.onSelected} />)}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={type.bodyStrong}>{label}</Text>
                        <Text numberOfLines={1} style={type.caption}>
                          {shortDate(share.expense.date, language)}
                          {partial ? `, ${t('restano {0}', fmt(money(share.remaining - units), language))}` : ''}
                        </Text>
                      </View>
                    </Pressable>
                    {on ? (
                      <TextInput accessibilityLabel={t('Importo per {0}', label)} inputMode="decimal" keyboardType="decimal-pad" selectTextOnFocus
                        value={edits[share.id] ?? fmtInput(units, currency, language)}
                        onChangeText={value => setEdits(current => ({ ...current, [share.id]: value }))} style={styles.shareInput} />
                    ) : <Amount value={money(share.remaining)} size={15} style={{ color: color.textSecondary }} />}
                  </View>
                );
              })}
            </View>
            {unassigned > 0 && total > 0 && (
              <Text accessibilityRole="alert" style={[type.caption, { color: color.warning }]}>
                {t('Restano {0} senza una spesa da chiudere: scrivi un importo più basso o spunta un’altra spesa.', fmt(money(unassigned), language))}
              </Text>
            )}
            {failed && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>
              {t('Controlla che le quote non superino il residuo o l’accredito disponibile.')}</Text>}
            <Button label={t('Registra rimborso')} icon="check" disabled={!canSave} onPress={() => void save()} />
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}

function fmt(value: ReturnType<typeof moneyFromMinorUnits>, language: 'it' | 'en') {
  return formatAmount(value, language);
}
function fmtInput(units: number, currency: CurrencyCode, language: 'it' | 'en') {
  const plain = minorUnitsToDecimal(units, currency);
  return language === 'it' ? plain.replace('.', ',') : plain;
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  entry: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: space.sm },
  input: { fontFamily: font.semibold, fontSize: 44, letterSpacing: -1, color: color.text, textAlign: 'center', width: 200, paddingVertical: 4, borderWidth: 0, outlineStyle: 'none' as never },
  currency: { fontFamily: font.semibold, fontSize: 22, color: color.textSecondary },
  tiles: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.inset,
    backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  tileAccount: { backgroundColor: withAlpha(color.blue, 0.14) },
  tileOpen: { borderColor: color.textSecondary },
  list: { backgroundColor: color.surfaceInset, borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, overflow: 'hidden' },
  separator: { borderTopWidth: 1, borderTopColor: color.border },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  shareMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minWidth: 0 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: color.textMuted, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: color.positive, borderColor: color.positive },
  dash: { width: 10, height: 2, borderRadius: 1, backgroundColor: color.positive },
  boxPartial: { backgroundColor: 'transparent', borderColor: color.positive },
  shareInput: { width: 96, textAlign: 'right', fontFamily: font.semibold, fontSize: 15, color: color.text, paddingVertical: 4,
    borderBottomWidth: 1, borderBottomColor: color.border, outlineStyle: 'none' as never },
});
