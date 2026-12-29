import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { shareProgress } from '@/domain/ledger/reimbursements';
import type { ReimbursementTreatment } from '@/domain/ledger/reimbursements';
import { accountAppearance, lookups, movementVisual } from '@/features/insights/rows';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { getLocalArchive } from '@/features/local-ledger/database';
import { today } from '@/features/local-ledger/presentation';
import { accountOptions, currencyOptions, personOptions } from '@/features/pickers/options';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { AwaitingAmount, CommitRow, DetailGroup, StatusPill, SummaryCard, sortedTotals } from '@/features/commitments/parts';
import { personColor } from '@/features/preferences/person-appearance';
import {
  Amount, ArchiveStatus, Button, Card, CardHeader, Chip, Columns, EmptyState, Field, IconBadge, IconButton, ListRow, PageHeader, LoadingState, PersonAvatar, Screen, useLayout, Confirmed,
} from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { SelectField } from '@/ui/picker';
import { formatAmount, normalizeAmountInput, shortDate } from '@/ui/format';
import { color, space, type as typography } from '@/ui/theme';

type Data = Awaited<ReturnType<LedgerArchive['snapshot']>>;
const treatmentLabels: Record<ReimbursementTreatment, string> = {
  shared: 'Spesa condivisa',
  personal: 'Rimborso di una mia spesa',
};

export default function ReimbursementsScreen() {
  const { t, amountInput, language } = useLedgerPresentation();
  const router = useRouter();
  const { ready, desktop } = useLayout();
  const params = useLocalSearchParams<{ expense?: string }>();
  const expense = ready ? params.expense : undefined;
  const [context, setContext] = useState<{ archive: LedgerArchive; data: Data } | null>();
  const [personId, setPersonId] = useState('');
  const [newName, setNewName] = useState('');
  const [addingPerson, setAddingPerson] = useState(false);
  const [shareAmount, setShareAmount] = useState('');
  const [treatment, setTreatment] = useState<ReimbursementTreatment>('shared');
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(today);
  const [paymentId, setPaymentId] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [showDeposits, setShowDeposits] = useState(false);
  const [showAllShares, setShowAllShares] = useState(false);
  const [openShare, setOpenShare] = useState('');
  const [error, setError] = useState<string>();
  const [openFailed, setOpenFailed] = useState(false);
  /** Bumped by "Riprova" when the archive could not be opened. */
  const [attempt, setAttempt] = useState(0);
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
        if (active) {
          setContext(archive && data ? { archive, data } : null);
          setOpenFailed(false);
        }
      } catch {
        if (active) setOpenFailed(true);
      }
    }
    void read();
    const stop = subscribeToArchiveChanges(() => void read());
    return () => { active = false; stop(); };
    // "Riprova" bumps attempt to open the archive again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]));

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
    const personCurrencies = outstanding.get(id);
    const nextCurrency = personCurrencies?.has(currency) ? currency : personCurrencies?.keys().next().value;
    if (nextCurrency && nextCurrency !== currency) {
      setCurrency(nextCurrency);
      setAccountId('');
    }
    setPersonId(id);
    setAmounts({});
    setPaymentId('');
    setShareAmount('');
    setTreatment(preferred);
    setShowDeposits(false);
    setShowAllShares(false);
    nextPayment.current = undefined;
  }

  const data = context?.data;
  const reimbursements = data?.reimbursements;
  const lookup = data && lookups(data);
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
  const outstanding = new Map<string, Map<CurrencyCode, bigint>>();
  for (const share of progress) {
    const source = index.get(share.expense_id);
    if (source?.type !== 'expense' || share.remaining <= 0) continue;
    const balances = outstanding.get(share.person_id) ?? new Map<CurrencyCode, bigint>();
    const code = source.amount.currency;
    balances.set(code, (balances.get(code) ?? 0n) + BigInt(share.remaining));
    outstanding.set(share.person_id, balances);
  }
  const personBalances = outstanding.get(personId);
  const paymentCurrencies = [...new Set([currency, ...(personBalances?.keys() ?? [])])].sort();
  const hasAmounts = openShares.some(share => amounts[share.id]?.trim());
  const depositChoices = (data?.entries ?? []).flatMap(({ movement }) => {
    if (movement.type !== 'income' || movement.amount.currency !== currency) return [];
    const saved = receivedByPayment.get(movement.id);
    const available = movement.amount.minorUnits - (saved?.amount ?? 0);
    return available > 0 && (!saved?.personId || saved.personId === personId) ? [{ movement, available }] : [];
  });

  function addPerson() {
    void perform(async archive => {
      nextPerson.current ??= randomUUID();
      await archive.savePerson({ id: nextPerson.current, name: newName });
      selectPerson(nextPerson.current);
      nextPerson.current = undefined;
      setNewName('');
      setAddingPerson(false);
    }, t('Impossibile salvare la persona. Controlla che il nome sia distinto.'));
  }

  function recordPayment() {
    if (!selectedPerson) return;
    void perform(async archive => {
      const portions = openShares.flatMap(share => {
        const raw = amounts[share.id]?.trim();
        return raw ? [{ shareId: share.id, minorUnits: parseMoney(normalizeAmountInput(raw, language, currency), currency).minorUnits }] : [];
      });
      nextPayment.current ??= randomUUID();
      const total = portions.reduce((sum, portion) => sum + BigInt(portion.minorUnits), 0n);
      await archive.recordReimbursement({
        payment: showDeposits ? { id: paymentId } : {
          id: nextPayment.current,
          accountId,
          date: parseAccountingDate(date),
          note: t('Rimborso da {0}', selectedPerson.name),
          amount: moneyFromMinorUnits(Number(total), currency),
        },
        portions,
      });
      nextPayment.current = undefined;
      setAmounts({});
      setPaymentId('');
      setMessage(t('Rimborso registrato.'));
    }, t('Controlla che le quote non superino il residuo o l’accredito disponibile.'));
  }

  const personForm = (addingPerson || (expense && people.length === 0)) && (
    <>
      <Field label={t('Nome della persona')} placeholder={t('Es. Marta')} value={newName} onChangeText={setNewName} editable={!busy} />
      <View style={styles.actions}>
        {(people.length > 0 || !expense) && (
          <Button label={t('Annulla')} variant="secondary" compact disabled={busy}
            onPress={() => { setAddingPerson(false); setNewName(''); }} />
        )}
        <Button label={t('Aggiungi persona')} icon="plus" variant="light" compact
          disabled={busy || !newName.trim()} onPress={addPerson} />
      </View>
    </>
  );

  const paymentForm = !expense && selectedPerson && (
    <Card>
      <CardHeader icon="arrowDown" title={t('Registra il rimborso di {0}', selectedPerson.name)} />
      {paymentCurrencies.length > 1 && (
        <SelectField label={t('Valuta')} value={currency} disabled={busy} options={currencyOptions(language, { only: paymentCurrencies })}
          onChange={code => {
            if (currency === code) return;
            setCurrency(code as typeof currency);
            setAmounts({});
            setAccountId('');
            setPaymentId('');
            nextPayment.current = undefined;
          }} />
      )}
      {openShares.length === 0 ? (
        <Text style={typography.caption}>{t('Nessuna quota aperta in')} {currency}.</Text>
      ) : (
        <>
          {showDeposits ? (
            <View style={styles.stack}>
              {depositChoices.length === 0 && <Text style={typography.caption}>{t('Nessun accredito disponibile in')} {currency}.</Text>}
              {depositChoices.map(({ movement, available }) => {
                const account = lookup?.accounts.get(movement.accountId);
                const look = account && accountAppearance(account);
                return (
                  <ListRow key={movement.id} icon={look?.icon} tint={look?.color}
                    title={movement.note?.trim() || account?.name || t('Entrata')}
                    subtitle={[shortDate(movement.date, language), account?.name].filter(Boolean).join(', ')}
                    right={<Amount value={{ currency, minorUnits: available }} />}
                    selected={paymentId === movement.id} onPress={() => { if (!busy) setPaymentId(movement.id); }} />
                );
              })}
            </View>
          ) : (
            <>
              <View style={styles.stack}>
                <Text style={typography.label}>{t('Data accredito')}</Text>
                <DatePicker label={t('Data accredito')} value={date} onChange={setDate} />
              </View>
              <View style={styles.stack}>
                <SelectField label={t('Conto che ha ricevuto i soldi')} value={accountId} placeholder={t('Scegli un conto')} disabled={busy}
                  onChange={setAccountId} options={accountOptions(accounts)} />
                {accounts.length === 0 && <Text style={typography.caption}>{t('Nessun conto attivo in {0}.', currency)}</Text>}
              </View>
            </>
          )}
          {openShares.map((share, i) => {
            const source = index.get(share.expense_id);
            const label = source?.note?.trim() || (source && shortDate(source.date, language)) || t('Spesa');
            return (
              <Field key={share.id} inputMode="decimal" editable={!busy}
                label={t('Quota {0}, {1}, da ricevere {2}', i + 1, label, formatAmount({ currency, minorUnits: share.remaining }, language))}
                value={amounts[share.id] ?? ''}
                onChangeText={value => setAmounts(values => ({ ...values, [share.id]: value }))} />
            );
          })}
          <Button label={showDeposits ? t('Abbina al movimento') : t('Registra rimborso')}
            disabled={busy || !hasAmounts || (showDeposits ? !paymentId : !accounts.some(account => account.id === accountId))}
            onPress={recordPayment} />
          <Button label={showDeposits ? t('Nuovo accredito') : t('Collega accredito esistente')} variant="secondary" compact
            disabled={busy} onPress={() => {
              setShowDeposits(!showDeposits);
              setPaymentId('');
              nextPayment.current = undefined;
            }} />
        </>
      )}
    </Card>
  );

  const totals = new Map<CurrencyCode, number>();
  let openCount = 0;
  for (const share of progress) {
    const source = index.get(share.expense_id);
    if (source?.type !== 'expense' || share.remaining <= 0) continue;
    openCount += 1;
    totals.set(source.amount.currency, (totals.get(source.amount.currency) ?? 0) + share.remaining);
  }
  const fallback = (data?.preferences.primary_currency ?? 'EUR') as CurrencyCode;

  const peopleCard = (
    <Card>
      <CardHeader icon="people" title={t('Persone')}
        right={people.length > 0 && !addingPerson ? <IconButton icon="plus" label={t('Aggiungi persona')} disabled={busy} onPress={() => setAddingPerson(true)} /> : undefined} />
      {personForm}
      {people.length === 0 && !addingPerson && (
        <EmptyState icon="people" title={t('Nessuna persona')} body={t('Aggiungi chi divide le spese con te: qui vedi quanto ti deve.')}
          action={<Button label={t('Aggiungi persona')} icon="plus" variant="light" compact onPress={() => setAddingPerson(true)} />} />
      )}
      <View>
        {people.map((person, position) => {
          const balances = outstanding.get(person.id);
          const count = progress.filter(share => share.person_id === person.id && share.remaining > 0).length;
          return (
            <CommitRow key={person.id} first={position === 0} title={person.name} selected={personId === person.id}
              leading={<PersonAvatar name={person.name} tint={personColor(person)} size={38} />}
              subtitle={count ? t(count === 1 ? '1 quota aperta' : '{0} quote aperte', count) : t('Nessuna quota aperta.')}
              right={balances
                ? [...balances].map(([code, minorUnits]) => <AwaitingAmount key={code} currency={code} minorUnits={Number(minorUnits)} />)
                : count === 0 && progress.some(share => share.person_id === person.id) ? <StatusPill label={t('Restituito')} tint={color.positive} /> : undefined}
              onPress={() => { if (!busy) selectPerson(personId === person.id ? '' : person.id); }} />
          );
        })}
      </View>
    </Card>
  );

  const sharesCard = data && lookup && (
    <Card>
      <CardHeader icon="list" title={selectedPerson && !expense ? t('Quote di {0}', selectedPerson.name) : t('Quote')}
        right={selectedPerson && !expense ? <Button label={t('Tutte')} variant="ghost" compact onPress={() => { if (!busy) selectPerson(''); }} /> : undefined} />
      {relevantShares.length === 0 && (
        <EmptyState icon="arrowDown" title={t('Nessuna quota registrata.')}
          body={t('Quando paghi per altri, apri la spesa e scegli «Dividi»: le quote compaiono qui.')} />
      )}
      <View>
        {(showAllShares ? relevantShares : relevantShares.slice(0, 25)).map((share, position) => {
          const source = index.get(share.expense_id);
          if (source?.type !== 'expense') return null;
          const visual = movementVisual(source, lookup, t);
          const person = people.find(item => item.id === share.person_id);
          const money = (minorUnits: number) => ({ currency: source.amount.currency, minorUnits });
          const plain = (minorUnits: number) => formatAmount(money(minorUnits), language);
          const open = openShare === share.id;
          return (
            <CommitRow key={share.id} first={position === 0} title={visual.title} selected={open}
              leading={<IconBadge icon={visual.icon} tint={visual.tint} />}
              subtitle={[person?.name, shortDate(source.date, language)].filter(Boolean).join(', ')}
              progress={share.received > 0 && share.remaining > 0 ? share.received / share.minor_units : undefined}
              right={share.remaining > 0
                ? <AwaitingAmount currency={source.amount.currency} minorUnits={share.remaining} />
                : <StatusPill label={t('Restituito')} tint={color.positive} />}
              onPress={() => setOpenShare(open ? '' : share.id)}>
              {open && (
                <>
                  <DetailGroup rows={[
                    [t('Quota'), plain(share.minor_units)],
                    [t('Restituito'), plain(share.received)],
                    [t('Da ricevere'), plain(share.remaining)],
                    [t('Come conta'), t(treatmentLabels[share.treatment])],
                  ]} />
                  {reimbursements?.receipts.filter(receipt => receipt.share_id === share.id).map(receipt => {
                    const credit = index.get(receipt.payment_id);
                    if (credit?.type !== 'income') return null;
                    const account = lookup.accounts.get(credit.accountId);
                    const look = account && accountAppearance(account);
                    return (
                      <View key={receipt.payment_id} style={styles.stack}>
                        <ListRow icon={look?.icon ?? 'arrowDown'} tint={look?.color}
                          title={account?.name ?? t('Entrata')} subtitle={shortDate(credit.date, language)}
                          href={{ pathname: '/movement', params: { id: credit.id } }}
                          right={<Amount value={money(receipt.minor_units)} signed tone="positive" />} />
                        <Button label={t('Scollega accredito dalla quota')} variant="ghost" compact disabled={busy}
                          onPress={() => void perform(async archive => {
                            await archive.unlinkReimbursement(receipt.payment_id, share.id);
                            setMessage(t('Quota scollegata. L’accredito resta nel registro.'));
                          }, t('Impossibile scollegare l’accredito.'))} />
                      </View>
                    );
                  })}
                  <View style={styles.actions}>
                    {selectedExpense && share.received === 0 && (
                      <Confirmed title={t('Rimuovere questa quota?')} body={t('La spesa resta nel registro, tutta a carico tuo.')} confirmLabel={t('Rimuovi')}
                        onConfirm={() => void perform(async archive => {
                          await archive.removeReimbursementShare(share.id);
                        }, t('Impossibile rimuovere una quota già rimborsata.'))}>
                        {ask => <Button label={t('Rimuovi quota')} variant="danger" compact disabled={busy} onPress={ask} />}
                      </Confirmed>
                    )}
                    <Button label={t('Apri la spesa')} variant="secondary" compact href={{ pathname: '/movement', params: { id: source.id } }} />
                  </View>
                </>
              )}
            </CommitRow>
          );
        })}
      </View>
      {!showAllShares && relevantShares.length > 25 && (
        <Button label={t('Mostra tutte ({0})', String(relevantShares.length))} variant="ghost" compact onPress={() => setShowAllShares(true)} />
      )}
    </Card>
  );

  const expenseColumn = (
    <>
      <Card>
        <CardHeader icon="people" title={t('Persone')} />
        {people.length > 0 && (
          <SelectField label={t('Chi ti rimborsa')} value={personId} placeholder={t('Scegli una persona')} disabled={busy}
            options={personOptions(people)} onChange={id => {
              const person = people.find(item => item.id === id);
              if (!person) return;
              const old = relevantShares.find(share => share.person_id === person.id);
              selectPerson(person.id, old?.treatment ?? person.preferred_treatment);
              if (old && selectedExpense) setShareAmount(amountInput({
                currency: selectedExpense.amount.currency, minorUnits: old.minor_units,
              }));
            }} />
        )}
        {personForm}
        {people.length > 0 && !addingPerson && (
          <Button label={t('Aggiungi persona')} icon="plus" variant="secondary" compact disabled={busy}
            onPress={() => setAddingPerson(true)} />
        )}
      </Card>
      {selectedExpense && (
        <Card>
          <CardHeader icon="money" title={t('Spesa lorda')} />
          <Amount value={selectedExpense.amount} size={28} />
          {selectedPerson && (
            <>
              <Field label={t('Quota di {0} in {1}', selectedPerson.name, selectedExpense.amount.currency)}
                inputMode="decimal" value={shareAmount} onChangeText={setShareAmount} editable={!busy} />
              <Text style={typography.label}>{t('Come conta nel riepilogo')}</Text>
              <View style={styles.chips}>
                {(['shared', 'personal'] as const).map(option => (
                  <Chip key={option} label={t(treatmentLabels[option])} selected={treatment === option}
                    onPress={() => { if (!busy) setTreatment(option); }} />
                ))}
              </View>
              <Text style={typography.caption}>
                {treatment === 'shared'
                  ? t('La quota della persona viene esclusa dalle tue spese personali.')
                  : t('La quota resta nelle tue spese personali anche dopo il rimborso.')}
              </Text>
              <Button label={t('Salva quota')} disabled={busy || !shareAmount.trim()} onPress={() => void perform(async archive => {
                await archive.saveReimbursementShare(selectedExpense.id, personId,
                  parseMoney(normalizeAmountInput(shareAmount, language, selectedExpense.amount.currency), selectedExpense.amount.currency), treatment);
                setMessage(t('Quota salvata.'));
              }, t('La quota deve essere positiva e rispettare la spesa lorda e i rimborsi ricevuti.'))} />
            </>
          )}
          <Button href="/reimbursements" variant="secondary" compact label={t('Apri Da ricevere per registrare un rimborso')} />
        </Card>
      )}
      {!!expense && !selectedExpense && <Text style={styles.warning}>{t('Spesa non disponibile.')}</Text>}
    </>
  );

  const summary = (
    <SummaryCard label={t('Da ricevere')} totals={sortedTotals(totals, fallback)} awaiting
      icon={<IconBadge icon="arrowDown" tint={color.warning} size={28} />}
      caption={openCount ? t(openCount === 1 ? '1 quota aperta' : '{0} quote aperte', openCount) : t(progress.length ? 'Ti hanno restituito tutto.' : 'Nessuna quota aperta.')} />
  );

  return (
    <Screen tabBar={false} maxWidth={1100}>
      <PageHeader title={expense ? t('Quote da rimborsare') : t('Da ricevere')}
        subtitle={desktop ? (expense ? t('Chi ti deve restituire una parte di questa spesa') : t('Soldi che altre persone ti devono restituire')) : undefined}
        back={() => (router.canGoBack() ? router.back() : expense ? router.dismissTo({ pathname: '/movement', params: { id: expense } }) : router.dismissTo('/'))} />
      {context === null && <Text style={typography.caption}>{t('Impossibile aprire l’archivio locale.')}</Text>}
      {context === undefined && (openFailed
        ? <ArchiveStatus status="error" onRetry={() => { setOpenFailed(false); setAttempt(value => value + 1); }} />
        : <LoadingState />)}
      {!!error && <Text accessibilityRole="alert" style={styles.warning}>{error}</Text>}
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.success}>{message}</Text>}
      {data && lookup && (
        <Columns ratios={[1, 1.25]}>{[
          <View key="people" style={styles.column}>{expense ? expenseColumn : <>{summary}{peopleCard}</>}</View>,
          <View key="shares" style={styles.column}>{paymentForm}{sharesCard}</View>,
        ]}</Columns>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  column: { gap: space.lg },
  stack: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm },
  warning: { ...typography.caption, color: color.warning },
  success: { ...typography.body, color: color.positive },
});
