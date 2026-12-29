import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { originalAmount } from '@/features/commitments/summary';
import { AwaitingAmount, CommitRow, DetailGroup, DetailHead, StatusPill, SummaryCard, sortedTotals } from '@/features/commitments/parts';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { today } from '@/features/local-ledger/presentation';
import { accountOptions } from '@/features/pickers/options';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import {
  ArchiveStatus, Amount, Button, Card, CardHeader, Columns, EmptyState, Field, IconBadge, PageHeader, PersonAvatar, ProgressBar, Screen, Segmented, useLayout,
} from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { SelectField } from '@/ui/picker';
import { formatAmount, normalizeAmountInput } from '@/ui/format';
import { color, space, type as typography } from '@/ui/theme';

type Form = {
  id: string;
  amount: string;
  cashAmount?: string;
  date: string;
} & (
  | { kind: 'new'; name: string; person: string; currency: CurrencyCode; cashAccountId?: string }
  | { kind: 'payment'; loanId: string; cashAccountId: string }
);

/** Prestiti fatti (money you lent) and Da pagare (your debts): summary, list and the detail of the chosen loan. */
export default function DebtsScreen() {
  const { direction, new: openNew, person: personParam, id: idParam } = useLocalSearchParams<{ direction?: string; new?: string; person?: string; id?: string }>();
  const { ready, desktop } = useLayout();
  const payable = !ready || direction !== 'receivable';
  const type = payable ? 'liability' : 'asset';
  const { t, language } = useLedgerPresentation();
  const router = useRouter();
  const { state, setState, retry } = useLocalSnapshot();
  const newForm = (): Form => ({ id: randomUUID(), kind: 'new', name: '', person: personParam ?? '', currency: ((state.status === 'ready' && state.snapshot.preferences.primary_currency) || 'EUR') as CurrencyCode, amount: '', date: today() });
  const [form, setForm] = useState<Form | undefined>(undefined);
  const [selectedId, setSelectedId] = useState(idParam);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const operation = useRef(false);
  const openedForNew = useRef(false);

  useEffect(() => {
    if (openNew !== '1') { openedForNew.current = false; return; }
    if (state.status !== 'ready' || openedForNew.current) return;
    openedForNew.current = true;
    setForm({
      id: randomUUID(), kind: 'new', name: '', person: personParam ?? '',
      currency: (state.snapshot.preferences.primary_currency || 'EUR') as CurrencyCode, amount: '', date: today(),
    });
  }, [openNew, personParam, state.status, state.status === 'ready' ? state.snapshot.preferences.primary_currency : '']);

  async function save(work: (archive: LedgerArchive) => Promise<void>, select?: string) {
    if (state.status !== 'ready' || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(false);
    try {
      await work(state.archive);
      setForm(undefined);
      if (select) setSelectedId(select);
      try {
        setState({ ...state, snapshot: await state.archive.snapshot() });
      } catch {
        retry();
      }
    } catch {
      setError(true);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  function submit() {
    if (!form || state.status !== 'ready') return;
    const currency = form.kind === 'new' ? form.currency : state.snapshot.accounts.find(account => account.id === form.loanId)?.currency;
    if (!currency) return;
    void save(async archive => {
      const date = parseAccountingDate(form.date.trim());
      const amount = parseMoney(normalizeAmountInput(form.amount, language, currency), currency);
      const cashCurrency = state.snapshot.accounts.find(account => account.id === form.cashAccountId)?.currency;
      const cashAmount = cashCurrency && cashCurrency !== currency
        ? parseMoney(normalizeAmountInput(form.cashAmount ?? '', language, cashCurrency), cashCurrency)
        : undefined;
      if (form.kind === 'new') {
        await archive.openPersonalLoan({ ...form, type, date, amount, cashAmount });
      } else {
        await archive.recordLoanSettlement({ ...form, date, amount, cashAmount });
      }
    }, form.kind === 'new' ? form.id : form.loanId);
  }

  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const accounts = snapshot?.accounts.filter(account => !account.archived) ?? [];
  const paymentDebt = form?.kind === 'payment' ? accounts.find(account => account.id === form.loanId) : undefined;
  const currency = form?.kind === 'new' ? form.currency : paymentDebt?.currency;
  const eligible = accounts.filter(account => account.id !== paymentDebt?.id);
  const cashCurrency = eligible.find(account => account.id === form?.cashAccountId)?.currency;
  const needsCashAmount = cashCurrency && cashCurrency !== currency;
  const money = (code: CurrencyCode, minorUnits: number) => formatAmount({ currency: code, minorUnits }, language);

  const items = (snapshot?.personalLoans ?? []).flatMap(loan => {
    const account = snapshot?.accounts.find(item => item.id === loan.account_id && item.type === type);
    const balance = snapshot?.balances.get(loan.account_id);
    if (!snapshot || !account || !balance) return [];
    const remaining = balance.minorUnits * (payable ? -1 : 1);
    const original = Math.max(remaining, originalAmount(account, snapshot.entries) ?? remaining);
    const person = snapshot.reimbursements.people.find(item => item.id === loan.person_id);
    return [{ account, person, remaining, original, currency: account.currency }];
  }).sort((a, b) => Number(b.remaining > 0) - Number(a.remaining > 0) || a.account.name.localeCompare(b.account.name));
  type Item = (typeof items)[number];
  const open = items.filter(item => item.remaining > 0);
  const totals = new Map<CurrencyCode, number>();
  for (const item of open) totals.set(item.currency, (totals.get(item.currency) ?? 0) + item.remaining);
  const fallback = (snapshot?.preferences.primary_currency ?? accounts[0]?.currency ?? 'EUR') as CurrencyCode;
  const chosen = items.find(item => item.account.id === selectedId) ?? (desktop ? items[0] : undefined);

  const startNew = () => { setError(false); setForm(newForm()); };
  const startPayment = (loanId: string) => {
    setError(false);
    setSelectedId(loanId);
    setForm({ id: randomUUID(), kind: 'payment', loanId, cashAccountId: '', amount: '', date: today() });
  };

  const formTitle = form && t(form.kind === 'new' ? (payable ? 'Nuovo debito' : 'Nuovo prestito') : (payable ? 'Registra pagamento' : 'Registra restituzione'));
  const formFields = form && (
    <>
      {form.kind === 'new' && (
        <>
          <Field label={t(payable ? 'Nome debito' : 'Nome prestito')} value={form.name} editable={!busy} onChangeText={name => setForm({ ...form, name })}
            placeholder={t(payable ? 'Es. Prestito auto' : 'Es. Anticipo vacanza')} />
          <Field label={t(payable ? 'Creditore' : 'A chi hai prestato')} value={form.person} editable={!busy} onChangeText={person => setForm({ ...form, person })}
            placeholder={t(payable ? 'Es. Banca' : 'Es. Marta')} />
          <CurrencyPicker value={form.currency} disabled={busy} onChange={code => setForm({ ...form, currency: code, cashAccountId: undefined, cashAmount: undefined })} />
        </>
      )}
      <Field label={t('Importo in {0}', currency ?? '')} value={form.amount} inputMode="decimal" editable={!busy} placeholder="0"
        onChangeText={amount => setForm({ ...form, amount })} />
      <DatePicker value={form.date} max={today()} onChange={date => setForm({ ...form, date })} />
      <SelectField label={t((form.kind === 'new') === payable ? 'Conto di accredito del prestito' : 'Conto di addebito')} disabled={busy}
        value={form.cashAccountId ?? ''} placeholder={t('Scegli un conto')}
        onChange={id => setForm(form.kind === 'new' ? { ...form, cashAccountId: id || undefined, cashAmount: undefined } : { ...form, cashAccountId: id, cashAmount: undefined })}
        options={[
          ...(form.kind === 'new' ? [{ value: '', label: t(payable ? 'Debito già esistente' : 'Prestito già esistente'), icon: 'close' as const,
            subtitle: t('Nessun movimento sui conti') }] : []),
          ...accountOptions(eligible, { balances: snapshot?.balances }),
        ]} />
      {needsCashAmount && (
        <Field label={t('Importo sul conto in {0}', cashCurrency)} value={form.cashAmount ?? ''} inputMode="decimal" editable={!busy}
          onChangeText={cashAmount => setForm({ ...form, cashAmount })} />
      )}
      {form.kind === 'payment' && eligible.length === 0 && <Text style={typography.caption}>{t('Aggiungi un conto per registrare il pagamento.')}</Text>}
      {error && <Text accessibilityRole="alert" style={styles.error}>{t('Salvataggio non riuscito. Controlla importo, data e residuo.')}</Text>}
      <View style={styles.actions}>
        <Button label={t('Annulla')} variant="secondary" compact disabled={busy} onPress={() => { setError(false); setForm(undefined); }} />
        <Button label={t('Salva')} variant="light" compact disabled={busy || !form.amount.trim() || Boolean(needsCashAmount && !form.cashAmount?.trim())
          || (form.kind === 'new' ? !form.name.trim() || !form.person.trim() : !form.cashAccountId)} onPress={submit} />
      </View>
    </>
  );
  const formCard = form && (
    <Card>
      <CardHeader icon={form.kind === 'new' ? 'plus' : payable ? 'arrowUp' : 'arrowDown'} title={formTitle ?? ''} />
      {formFields}
    </Card>
  );

  const leading = (item: Item, diameter = 38) => item.person && !payable
    ? <PersonAvatar name={item.person.name} tint={personColor(item.person)} size={diameter} />
    : <IconBadge icon={payable ? 'bank' : 'people'} tint={payable ? color.negative : color.blue} size={diameter} />;
  const settledLabel = (item: Item) => t(payable ? 'pagati {0} di {1}' : 'restituiti {0} di {1}',
    money(item.currency, item.original - Math.max(0, item.remaining)), money(item.currency, item.original));
  const remainingAmount = (item: Item, size: number) => !payable
    ? <AwaitingAmount currency={item.currency} minorUnits={Math.max(0, item.remaining)} size={size} />
    : <Amount value={{ currency: item.currency, minorUnits: Math.max(0, item.remaining) }} size={size} />;

  // Under the row on iPhone the name is already visible: the detail starts from the figure.
  const detail = (item: Item, inline = false) => (
    <>
      {!inline && <DetailHead leading={leading(item, 44)} title={item.account.name} subtitle={item.person?.name}
        right={item.remaining <= 0 ? <StatusPill label={t(payable ? 'Saldato' : 'Restituito')} tint={color.positive} /> : undefined} />}
      <View style={{ gap: space.xs }}>
        <Text style={typography.label}>{t(payable ? 'Devi ancora' : 'Ti deve ancora')}</Text>
        {remainingAmount(item, 34)}
      </View>
      <View style={{ gap: space.sm }}>
        <ProgressBar value={item.original ? (item.original - Math.max(0, item.remaining)) / item.original : 1} tint={payable ? color.blue : color.positive}
          label={t(payable ? 'Quanto hai restituito' : 'Quanto ti hanno restituito')} />
        <Text style={typography.caption}>{settledLabel(item)}</Text>
      </View>
      <DetailGroup rows={[
        [t('Importo iniziale'), money(item.currency, item.original)],
        [t(payable ? 'Creditore' : 'Persona'), item.person?.name ?? '?'],
        ...(item.remaining < 0 ? [[t('Saldo eccedente'), money(item.currency, -item.remaining)] as [string, string]] : []),
      ]} />
      <View style={styles.actions}>
        <Button label={t('Movimenti del conto')} variant="secondary" compact style={styles.grow} href={{ pathname: '/account', params: { id: item.account.id } }} />
        {!form && item.remaining > 0 && !item.account.archived && (
          <Button label={t(payable ? 'Registra pagamento' : 'Registra restituzione')} icon={payable ? 'arrowUp' : 'arrowDown'} variant="light" compact
            style={styles.grow} onPress={() => startPayment(item.account.id)} />
        )}
      </View>
    </>
  );

  const summary = snapshot && (
    <SummaryCard label={t(payable ? 'Devi ancora' : 'Ti devono ancora')} totals={sortedTotals(totals, fallback)} awaiting={!payable}
      icon={<IconBadge icon={payable ? 'bank' : 'people'} tint={payable ? color.negative : color.blue} size={28} />}
      caption={open.length === 0 ? t(payable ? 'Nessun debito aperto.' : 'Nessun prestito da restituire.')
        : t(payable ? (open.length === 1 ? '1 debito aperto' : '{0} debiti aperti') : (open.length === 1 ? '1 prestito aperto' : '{0} prestiti aperti'), open.length)}
      footer={!form && items.length > 0 && <Button label={t(payable ? 'Nuovo debito' : 'Nuovo prestito')} icon="plus" variant="light" compact onPress={startNew} />} />
  );

  const empty = snapshot && items.length === 0 && (
    <Card style={desktop && styles.fill}>
      <EmptyState icon={payable ? 'bank' : 'people'} title={t(payable ? 'Nessun debito registrato.' : 'Nessun prestito fatto.')}
        body={t(payable ? 'Registra un prestito ricevuto o un debito verso qualcuno e segna i pagamenti man mano.' : 'Registra i soldi che hai prestato e segna le restituzioni man mano.')}
        action={!form ? <Button label={t(payable ? 'Nuovo debito' : 'Nuovo prestito')} icon="plus" variant="light" compact onPress={startNew} /> : undefined} />
    </Card>
  );

  const list = snapshot && items.length > 0 && (
    <Card>
      <CardHeader icon="list" title={t(payable ? 'Debiti' : 'Prestiti')} />
      <View>
        {items.map((item, index) => {
          const selected = chosen?.account.id === item.account.id;
          const inline = !desktop && selected
            ? (form?.kind === 'payment' && form.loanId === item.account.id ? <><Text style={typography.heading}>{formTitle}</Text>{formFields}</> : detail(item, true))
            : undefined;
          return (
            <CommitRow key={item.account.id} first={index === 0} title={item.account.name} leading={leading(item)}
              subtitle={item.remaining > 0 && item.remaining < item.original ? settledLabel(item)
                : [item.person?.name, item.remaining > 0 ? t('{0} all’inizio', money(item.currency, item.original)) : undefined].filter(Boolean).join(', ')}
              progress={item.remaining > 0 && item.remaining < item.original ? (item.original - item.remaining) / item.original : undefined}
              progressTint={payable ? color.blue : color.positive}
              right={remainingAmount(item, 16)}
              rightSub={item.remaining <= 0 ? <StatusPill label={t(payable ? 'Saldato' : 'Restituito')} tint={color.positive} /> : undefined}
              selected={selected}
              onPress={() => {
                if (busy) return;
                if (form?.kind === 'payment') setForm(undefined);
                setSelectedId(!desktop && selected ? undefined : item.account.id);
              }}>
              {inline}
            </CommitRow>
          );
        })}
      </View>
    </Card>
  );

  const panel = form && (desktop || form.kind === 'new') ? formCard : desktop && chosen ? <Card>{detail(chosen)}</Card> : null;

  return (
    <Screen tabBar={false} maxWidth={1100}>
      <PageHeader title={t('Debiti e prestiti')} back={() => (router.canGoBack() ? router.back() : router.replace('/commitments'))}
 />
      <View style={desktop && styles.segmented}>
        <Segmented value={payable ? 'payable' : 'receivable'} onChange={value => {
          setSelectedId(undefined);
          if (form?.kind === 'payment') setForm(undefined);
          router.setParams({ direction: value === 'payable' ? undefined : 'receivable', id: undefined });
        }} options={[{ value: 'payable', label: t('Da pagare') }, { value: 'receivable', label: t('Prestiti fatti') }]} />
      </View>
      {state.status !== 'ready' && <ArchiveStatus status={state.status} onRetry={retry} />}
      {snapshot && (desktop ? (
        <Columns ratios={[1.35, 1]}>{[
          <View key="list" style={styles.column}>{summary}{list}</View>,
          <View key="panel" style={styles.column}>{panel ?? empty}</View>,
        ]}</Columns>
      ) : (
        <>{summary}{panel}{!form && empty}{list}</>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, flexWrap: 'wrap' },
  column: { gap: space.lg },
  segmented: { maxWidth: 420 },
  grow: { flexGrow: 1 },
  fill: { justifyContent: 'center' },
  error: { ...typography.caption, color: color.negative },
});
