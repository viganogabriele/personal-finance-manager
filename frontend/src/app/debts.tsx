import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { accountAppearance } from '@/features/insights/rows';
import { today } from '@/features/local-ledger/presentation';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, Field, IconBadge, PageHeader, Screen, Segmented, useLayout } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { normalizeAmountInput } from '@/ui/format';
import { color, type as typography } from '@/ui/theme';

type Form = {
  id: string;
  amount: string;
  cashAmount?: string;
  date: string;
} & (
  | { kind: 'new'; name: string; person: string; currency: CurrencyCode; cashAccountId?: string }
  | { kind: 'payment'; loanId: string; cashAccountId: string }
);

export default function DebtsScreen() {
  const { direction, new: openNew, person: personParam } = useLocalSearchParams<{ direction?: string; new?: string; person?: string }>();
  const { ready } = useLayout();
  const payable = !ready || direction !== 'receivable';
  const type = payable ? 'liability' : 'asset';
  const { t, language } = useLedgerPresentation();
  const router = useRouter();
  const { state, setState, retry } = useLocalSnapshot();
  const [form, setForm] = useState<Form | undefined>(() => (openNew === '1'
    ? { id: randomUUID(), kind: 'new', name: '', person: personParam ?? '', currency: 'EUR', amount: '', date: today() } : undefined));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const operation = useRef(false);

  async function save(work: (archive: LedgerArchive) => Promise<void>) {
    if (state.status !== 'ready' || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(false);
    try {
      await work(state.archive);
      setForm(undefined);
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
    });
  }

  const snapshot = state.status === 'ready' ? state.snapshot : undefined;
  const accounts = snapshot?.accounts.filter(account => !account.archived) ?? [];
  const paymentDebt = form?.kind === 'payment' ? accounts.find(account => account.id === form.loanId) : undefined;
  const currency = form?.kind === 'new' ? form.currency : paymentDebt?.currency;
  const eligible = accounts.filter(account => account.id !== paymentDebt?.id);
  const cashCurrency = eligible.find(account => account.id === form?.cashAccountId)?.currency;
  const needsCashAmount = cashCurrency && cashCurrency !== currency;

  const loans = snapshot?.personalLoans.filter(loan => snapshot.accounts.some(account => account.id === loan.account_id && account.type === type));

  const title = t(payable ? 'Da pagare' : 'Prestiti concessi');
  const formCard = form && (
    <Card>
      <CardHeader icon={payable ? 'arrowUp' : 'arrowDown'} title={t(form.kind === 'new' ? (payable ? 'Nuovo debito' : 'Nuovo credito personale') : (payable ? 'Registra pagamento' : 'Registra incasso'))} />
      {form.kind === 'new' && (
        <>
          <Field label={t(payable ? 'Nome debito' : 'Nome credito')} value={form.name} editable={!busy} onChangeText={name => setForm({ ...form, name })}
            placeholder={t(payable ? 'Es. Prestito auto' : 'Es. Anticipo vacanza')} />
          <Field label={t(payable ? 'Creditore' : 'Debitore')} value={form.person} editable={!busy} onChangeText={person => setForm({ ...form, person })} />
          <CurrencyPicker value={form.currency} disabled={busy} onChange={code => setForm({ ...form, currency: code, cashAccountId: undefined, cashAmount: undefined })} />
        </>
      )}
      <Field label={t('Importo · {0}', currency ?? '')} value={form.amount} inputMode="decimal" editable={!busy}
        onChangeText={amount => setForm({ ...form, amount })} />
      <DatePicker value={form.date} max={today()} onChange={date => setForm({ ...form, date })} />
      <Text style={typography.label}>{t((form.kind === 'new') === payable ? 'Conto di accredito del prestito' : 'Conto di addebito')}</Text>
      <View style={styles.chips}>
        {form.kind === 'new' && <Chip label={t(payable ? 'Debito già esistente' : 'Credito già esistente')} selected={!form.cashAccountId}
          onPress={() => setForm({ ...form, cashAccountId: undefined, cashAmount: undefined })} />}
        {eligible.map(account => {
          const look = accountAppearance(account);
          return <Chip key={account.id} label={account.name} icon={look.icon} tint={look.color} selected={account.id === form.cashAccountId}
            onPress={() => setForm({ ...form, cashAccountId: account.id, cashAmount: undefined })} />;
        })}
      </View>
      {needsCashAmount && (
        <Field label={t('Importo sul conto · {0}', cashCurrency)} value={form.cashAmount ?? ''} inputMode="decimal" editable={!busy}
          onChangeText={cashAmount => setForm({ ...form, cashAmount })} />
      )}
      {form.kind === 'payment' && eligible.length === 0 && <Text style={typography.caption}>{t('Aggiungi un conto per registrare il pagamento.')}</Text>}
      {error && <Text accessibilityRole="alert" style={{ color: color.negative }}>{t('Salvataggio non riuscito. Controlla importo, data e residuo.')}</Text>}
      <View style={styles.actions}>
        <Button label={t('Annulla')} variant="ghost" compact disabled={busy} onPress={() => { setError(false); setForm(undefined); }} />
        <Button label={t('Salva')} variant="light" compact disabled={busy || !form.amount.trim() || Boolean(needsCashAmount && !form.cashAmount?.trim())
          || (form.kind === 'new' ? !form.name.trim() || !form.person.trim() : !form.cashAccountId)} onPress={submit} />
      </View>
    </Card>
  );

  const list = snapshot && (
    <View style={{ gap: 10 }}>
      {loans?.length === 0 && !form && (
        <Card><EmptyState icon="people" title={t(payable ? 'Nessun debito registrato.' : 'Nessun credito registrato.')}
          body={t(payable ? 'Registra un prestito ricevuto o un debito verso qualcuno e segna i pagamenti man mano.' : 'Registra i soldi che hai prestato e segna gli incassi man mano.')} /></Card>
      )}
      {loans?.map(debt => {
        const account = snapshot.accounts.find(item => item.id === debt.account_id);
        const balance = snapshot.balances.get(debt.account_id);
        if (!account || !balance) return null;
        const remaining = balance.minorUnits * (payable ? -1 : 1);
        const person = snapshot.reimbursements.people.find(item => item.id === debt.person_id);
        return (
          <Card key={account.id}>
            <View style={styles.debtHead}>
              <IconBadge icon="people" tint={payable ? color.negative : color.positive} />
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={typography.bodyStrong}>{account.name}</Text>
                <Text style={typography.caption}>{person?.name}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={typography.caption}>{t(remaining > 0 ? 'Residuo' : remaining < 0 ? 'Saldo eccedente' : 'Saldato')}</Text>
                <Amount value={{ ...balance, minorUnits: Math.abs(remaining) }} size={20} />
              </View>
            </View>
            <View style={styles.actions}>
              <Button label={t('Movimenti del conto')} variant="ghost" compact href={{ pathname: '/account', params: { id: account.id } }} />
              {!form && remaining > 0 && !account.archived && <Button label={t(payable ? 'Registra pagamento' : 'Registra incasso')} variant="secondary" compact onPress={() => {
                setError(false);
                setForm({ id: randomUUID(), kind: 'payment', loanId: account.id, cashAccountId: '', amount: '', date: today() });
              }} />}
            </View>
          </Card>
        );
      })}
    </View>
  );

  return (
    <Screen tabBar={false} maxWidth={900}>
      <PageHeader title={title} back={() => (router.canGoBack() ? router.back() : router.replace('/commitments'))} actions={snapshot && !form && (
        <Button label={t(payable ? 'Nuovo debito' : 'Nuovo credito personale')} icon="plus" variant="light" compact onPress={() => {
          setError(false);
          setForm({ id: randomUUID(), kind: 'new', name: '', person: personParam ?? '', currency: 'EUR', amount: '', date: today() });
        }} />
      )} />
      <Segmented value={payable ? 'payable' : 'receivable'} onChange={value => router.setParams({ direction: value === 'payable' ? undefined : 'receivable' })}
        options={[{ value: 'payable', label: t('Da pagare') }, { value: 'receivable', label: t('Prestiti concessi') }]} />
      {state.status === 'loading' && <Card><EmptyState icon="people" title={t('Apertura archivio…')} /></Card>}
      {state.status === 'error' && <Card><EmptyState icon="close" title={t('Impossibile aprire l’archivio locale.')}
        action={<Button label={t('Riprova')} variant="secondary" onPress={retry} />} /></Card>}
      <Columns ratios={[1.2, 1]}>{[<View key="l">{list}</View>, <View key="r">{formCard}</View>]}</Columns>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
  debtHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
