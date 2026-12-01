import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { accountAppearance } from '@/features/insights/rows';
import { DatePicker } from '@/ui/date-picker';
import { space } from '@/ui/theme';
import { normalizeAmountInput } from '@/ui/format';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { randomUUID } from 'expo-crypto';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { shareProgress } from '@/domain/ledger/reimbursements';
import type { ReimbursementTreatment } from '@/domain/ledger/reimbursements';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { today } from '@/features/local-ledger/presentation';
import { Amount, Card, CardHeader, Chip, Columns, PageHeader, Screen, useLayout } from '@/ui/components';

type Data = Awaited<ReturnType<LedgerArchive['snapshot']>>;
const treatmentLabels: Record<ReimbursementTreatment, string> = {
  shared: 'Spesa condivisa',
  personal: 'Rimborso di una mia spesa',
};

export default function ReimbursementsScreen() {
  const { t, formatDelta, dateFormat, amountInput, language } = useLedgerPresentation();
  const router = useRouter();
  const { ready } = useLayout();
  const params = useLocalSearchParams<{ expense?: string }>();
  const expense = ready ? params.expense : undefined;
  const [context, setContext] = useState<{ archive: LedgerArchive; data: Data } | null>();
  const [personId, setPersonId] = useState('');
  const [newName, setNewName] = useState('');
  const [shareAmount, setShareAmount] = useState('');
  const [treatment, setTreatment] = useState<ReimbursementTreatment>('shared');
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(today);
  const [paymentId, setPaymentId] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [showDeposits, setShowDeposits] = useState(false);
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const nextPerson = useRef<string | undefined>(undefined);
  const nextPayment = useRef<string | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    let active = true;
    async function read() {
      try {
        const archive = await getLocalArchive();
        const data = archive ? await archive.snapshot() : undefined;
        if (active) setContext(archive && data ? { archive, data } : null);
      } catch {
        if (active) setError('Impossibile aprire l’archivio locale.');
      }
    }
    void read();
    const stop = subscribeToArchiveChanges(() => void read());
    return () => { active = false; stop(); };
  }, []));

  async function perform(work: (archive: LedgerArchive) => Promise<void>, failure: string) {
    if (!context || running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await work(context.archive);
      setContext({ archive: context.archive, data: await context.archive.snapshot() });
    } catch {
      setError(failure);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function selectPerson(id: string, preferred: ReimbursementTreatment = 'shared') {
    setPersonId(id);
    setAmounts({});
    setPaymentId('');
    setShareAmount('');
    setTreatment(preferred);
    setShowDeposits(false);
    nextPayment.current = undefined;
  }

  const data = context?.data;
  const reimbursements = data?.reimbursements;
  const index = new Map(data?.entries.map(entry => [entry.movement.id, entry.movement]));
  const people = reimbursements?.people ?? [];
  const selectedPerson = people.find(person => person.id === personId);
  const entry = expense ? index.get(expense) : undefined;
  const selectedExpense = entry?.type === 'expense' ? entry : undefined;
  const progress = reimbursements ? shareProgress(reimbursements) : [];
  const relevantShares = progress.filter(share => selectedExpense
    ? share.expense_id === selectedExpense.id
    : !personId || share.person_id === personId);
  const openShares = relevantShares.filter(share => {
    const source = index.get(share.expense_id);
    return share.remaining > 0 && source?.type === 'expense' && source.amount.currency === currency;
  });
  const accounts = data?.accounts.filter(account => !account.archived && account.currency === currency) ?? [];
  const receivedByPayment = new Map<string, { amount: number; personId?: string }>();
  const sharesById = new Map(progress.map(share => [share.id, share]));
  for (const receipt of reimbursements?.receipts ?? []) {
    const previously = receivedByPayment.get(receipt.payment_id);
    receivedByPayment.set(receipt.payment_id, {
      amount: (previously?.amount ?? 0) + receipt.minor_units,
      personId: sharesById.get(receipt.share_id)?.person_id,
    });
  }
  const outstanding = new Map<string, { personId: string; currency: CurrencyCode; minorUnits: bigint }>();
  for (const share of relevantShares) {
    const expenseEntry = index.get(share.expense_id);
    if (expenseEntry?.type !== 'expense' || share.remaining <= 0) continue;
    const code = expenseEntry.amount.currency;
    const key = JSON.stringify([share.person_id, code]);
    outstanding.set(key, { personId: share.person_id, currency: code,
      minorUnits: (outstanding.get(key)?.minorUnits ?? 0n) + BigInt(share.remaining) });
  }
  const depositChoices = (data?.entries ?? []).flatMap(({ movement }) => {
    if (movement.type !== 'income' || movement.amount.currency !== currency) return [];
    const saved = receivedByPayment.get(movement.id);
    const available = movement.amount.minorUnits - (saved?.amount ?? 0);
    return available > 0 && (!saved?.personId || saved.personId === personId) ? [{ movement, available }] : [];
  });

  return (
    <Screen tabBar={false} maxWidth={900}>
        <PageHeader title={expense ? t('Quote da rimborsare') : t('Da ricevere')}
          subtitle={expense ? t('Chi ti deve restituire una parte di questa spesa') : t('Soldi che altre persone ti devono restituire')}
          back={() => (router.canGoBack() ? router.back() : expense ? router.dismissTo({ pathname: '/movement', params: { id: expense } }) : router.dismissTo('/'))} />
        {context === null && <Text style={controls.secondary}>{t('I rimborsi sono disponibili nell’app mobile.')}</Text>}
        {error && <Text accessibilityRole="alert" style={controls.warning}>{t(error)}</Text>}
        {message && <Text accessibilityLiveRegion="polite" style={controls.body}>{message}</Text>}
        {data && (
          <Columns ratios={[1, 1.4]}>{[
            <View key="people" style={{ gap: space.md }}>
            <Card>
              <CardHeader icon="people" title={t('Persone')} />
              <View style={controls.row}>
                {!expense && <LedgerAction label={t('Tutte le persone')} selected={!personId} onPress={() => selectPerson('')} />}
                {people.map(person => <LedgerAction key={person.id} label={person.name} selected={personId === person.id}
                  disabled={busy} onPress={() => {
                    const old = relevantShares.find(share => share.person_id === person.id);
                    selectPerson(person.id, old?.treatment ?? person.preferred_treatment);
                    if (old && selectedExpense) setShareAmount(amountInput({
                      currency: selectedExpense.amount.currency, minorUnits: old.minor_units,
                    }));
                  }} />)}
              </View>
              <LedgerField label={t('Nome della persona')} value={newName} onChangeText={setNewName} editable={!busy} />
              <LedgerAction label={t('Aggiungi persona')} disabled={busy || !newName.trim()} onPress={() => void perform(async archive => {
                nextPerson.current ??= randomUUID();
                await archive.savePerson({ id: nextPerson.current, name: newName });
                selectPerson(nextPerson.current);
                nextPerson.current = undefined;
                setNewName('');
              }, t('Impossibile salvare la persona. Controlla che il nome sia distinto.'))} />
            </Card>

            {selectedExpense && (
              <View style={controls.card}>
                <Text style={controls.body}>{t('Spesa lorda ·')} {formatDelta(selectedExpense.amount)}</Text>
                {selectedPerson && (
                  <>
                    <LedgerField label={t('Quota di {0} · {1}', selectedPerson.name, selectedExpense.amount.currency)}
                      inputMode="decimal" value={shareAmount} onChangeText={setShareAmount} editable={!busy} />
                    <Text style={controls.secondary}>{t('Come conta nel riepilogo')}</Text>
                    <View style={controls.row}>
                      {(['shared', 'personal'] as const).map(option => (
                        <LedgerAction key={option} label={t(treatmentLabels[option])} selected={treatment === option}
                          disabled={busy} onPress={() => setTreatment(option)} />
                      ))}
                    </View>
                    <Text style={controls.secondary}>
                      {treatment === 'shared'
                        ? t('La quota della persona viene esclusa dalle tue spese personali.')
                        : t('La quota resta nelle tue spese personali anche dopo il rimborso.')}
                    </Text>
                    <LedgerAction label={t('Salva quota')} disabled={busy || !shareAmount.trim()} onPress={() => void perform(async archive => {
                      await archive.saveReimbursementShare(selectedExpense.id, personId,
                        parseMoney(normalizeAmountInput(shareAmount, language, selectedExpense.amount.currency), selectedExpense.amount.currency), treatment);
                      setMessage(t('Quota salvata.'));
                    }, t('La quota deve essere positiva e rispettare la spesa lorda e i rimborsi ricevuti.'))} />
                  </>
                )}
                <Link href="/reimbursements" style={controls.link}>{t('Apri Da ricevere per registrare un rimborso')}</Link>
              </View>
            )}
            {expense && !selectedExpense && <Text style={controls.warning}>{t('Spesa non disponibile.')}</Text>}

            {!expense && outstanding.size > 0 && (
              <Card>
                <CardHeader icon="people" title={t('Residuo per persona')} />
                {[...outstanding].map(([key, total]) => {
                  const label = people.find(person => person.id === total.personId)?.name ?? '';
                  return (
                    <Card key={key}>
                      <Chip label={label} onPress={() => { selectPerson(total.personId); setCurrency(total.currency); setAccountId(''); }} />
                      <Amount value={{ currency: total.currency, minorUnits: total.minorUnits }} size={22} />
                    </Card>
                  );
                })}
              </Card>
            )}
            </View>,
            <View key="shares" style={{ gap: space.md }}>
            <View style={controls.card}>
              <Text accessibilityRole="header" style={controls.heading}>{t('Quote e accrediti')}</Text>
              {relevantShares.length === 0 && <Text style={controls.secondary}>{t('Nessuna quota registrata.')}</Text>}
              {relevantShares.map(share => {
                const source = index.get(share.expense_id);
                if (source?.type !== 'expense') return null;
                const label = people.find(person => person.id === share.person_id)?.name;
                const name = source.note?.trim() || t('Spesa');
                const account = data.accounts.find(item => item.id === source.accountId);
                const money = (minorUnits: number) => formatDelta({ currency: source.amount.currency, minorUnits });
                return (
                  <View key={share.id} style={controls.card}>
                    <Link href={{ pathname: '/movement', params: { id: source.id } }} style={controls.link}>
                      {label} · {name}
                    </Link>
                    <Text style={controls.secondary}>{dateFormat.format(new Date(source.date))} · {account?.name}</Text>
                    <Text style={controls.secondary}>{t(treatmentLabels[share.treatment])}</Text>
                    <Text style={controls.body}>{t('Quota')} {money(share.minor_units)} {t('· Ricevuto')} {money(share.received)}</Text>
                    <Text style={controls.body}>{t('Residuo')} {money(share.remaining)}</Text>
                    {reimbursements?.receipts.filter(receipt => receipt.share_id === share.id).map(receipt => {
                      const credit = index.get(receipt.payment_id);
                      if (credit?.type !== 'income') return null;
                      const destination = data.accounts.find(item => item.id === credit.accountId);
                      return (
                        <View key={receipt.payment_id}>
                          <Link href={{ pathname: '/movement', params: { id: credit.id } }} style={controls.link}>
                            {dateFormat.format(new Date(credit.date))} · {destination?.name} · {money(receipt.minor_units)}
                          </Link>
                          <LedgerAction label={t('Scollega accredito dalla quota')} disabled={busy} onPress={() => void perform(async archive => {
                            await archive.unlinkReimbursement(receipt.payment_id, share.id);
                            setMessage(t('Quota scollegata. L’accredito resta nel registro.'));
                          }, t('Impossibile scollegare l’accredito.'))} />
                        </View>
                      );
                    })}
                    {selectedExpense && share.received === 0 && (
                      <LedgerAction label={t('Rimuovi quota')} disabled={busy} onPress={() => void perform(async archive => {
                        await archive.removeReimbursementShare(share.id);
                      }, t('Impossibile rimuovere una quota già rimborsata.'))} />
                    )}
                  </View>
                );
              })}
            </View>

            {!expense && selectedPerson && (
              <View style={controls.card}>
                <Text accessibilityRole="header" style={controls.heading}>{t('Registra rimborso ·')} {selectedPerson.name}</Text>
                <View style={controls.row}>
                  {[...new Set([currency, ...[...outstanding.values()].map(total => total.currency)])].sort().map(code => <LedgerAction key={code} label={code} selected={currency === code}
                    disabled={busy} onPress={() => {
                      setCurrency(code); setAmounts({}); setAccountId(''); setPaymentId(''); nextPayment.current = undefined;
                    }} />)}
                </View>
                {openShares.length === 0 && <Text style={controls.secondary}>{t('Nessuna quota aperta in')} {currency}.</Text>}
                {openShares.length > 0 && (
                  <>
                    <LedgerAction label={showDeposits ? t('Nuovo accredito') : t('Collega accredito esistente')}
                      disabled={busy} onPress={() => {
                        setShowDeposits(!showDeposits); setPaymentId(''); nextPayment.current = undefined;
                      }} />
                    {showDeposits ? (
                      <>
                        {depositChoices.length === 0 && <Text style={controls.secondary}>{t('Nessun accredito disponibile in')} {currency}.</Text>}
                        {depositChoices.map(({ movement, available }) => <LedgerAction key={movement.id} selected={paymentId === movement.id}
                          disabled={busy} label={`${dateFormat.format(new Date(movement.date))} · ${data.accounts.find(item => item.id === movement.accountId)?.name} · ${formatDelta({ currency, minorUnits: available })}${movement.note ? ` · ${movement.note}` : ''}`}
                          onPress={() => setPaymentId(movement.id)} />)}
                      </>
                    ) : (
                      <>
                        <DatePicker label={t('Data accredito')} value={date} onChange={setDate} />
                        <Text style={controls.secondary}>{t('Conto che ha ricevuto i soldi')}</Text>
                        <View style={controls.row}>{accounts.map(account => {
                          const look = accountAppearance(account);
                          return <Chip key={account.id} label={account.name} icon={look.icon} tint={look.color} selected={accountId === account.id}
                            onPress={() => { if (!busy) setAccountId(account.id); }} />;
                        })}</View>
                      </>
                    )}
                    {openShares.map((share, i) => (
                      <LedgerField key={share.id} inputMode="decimal" editable={!busy}
                        label={t('Quota {0} · {1} · residuo {2}', i + 1, index.get(share.expense_id)?.note || index.get(share.expense_id)?.date || t('Spesa'), formatDelta({ currency, minorUnits: share.remaining }))}
                        value={amounts[share.id] ?? ''}
                        onChangeText={value => setAmounts(values => ({ ...values, [share.id]: value }))} />
                    ))}
                    <LedgerAction label={showDeposits ? t('Abbina al movimento') : t('Registra rimborso')} primary
                      disabled={busy || (showDeposits ? !paymentId : !accountId)} onPress={() => void perform(async archive => {
                        const portions = openShares.flatMap(share => {
                          const raw = amounts[share.id]?.trim();
                          return raw ? [{ shareId: share.id, minorUnits: parseMoney(normalizeAmountInput(raw, language, currency), currency).minorUnits }] : [];
                        });
                        nextPayment.current ??= randomUUID();
                        const total = portions.reduce((sum, portion) => sum + BigInt(portion.minorUnits), 0n);
                        await archive.recordReimbursement({
                          payment: showDeposits ? { id: paymentId } : {
                            id: nextPayment.current, accountId, date: parseAccountingDate(date.trim()), note: t('Rimborso da {0}', selectedPerson.name),
                            amount: moneyFromMinorUnits(Number(total), currency),
                          },
                          portions,
                        });
                        nextPayment.current = undefined;
                        setAmounts({});
                        setPaymentId('');
                        setMessage(t('Rimborso registrato.'));
                      }, t('Controlla che le quote non superino il residuo o l’accredito disponibile.'))} />
                  </>
                )}
              </View>
            )}
            </View>,
          ]}</Columns>
        )}
    </Screen>
  );
}
