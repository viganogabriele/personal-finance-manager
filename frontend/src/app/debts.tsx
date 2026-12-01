import { randomUUID } from 'expo-crypto';
import { Link, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { dashboard } from '@/features/local-ledger/dashboard-controls';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { today } from '@/features/local-ledger/presentation';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';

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
  const { direction } = useLocalSearchParams<{ direction?: string }>();
  const payable = direction !== 'receivable';
  const type = payable ? 'liability' : 'asset';
  const { t, formatDelta } = useLedgerPresentation();
  const { state, setState, retry } = useLocalSnapshot();
  const [form, setForm] = useState<Form>();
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
      const amount = parseMoney(form.amount.trim().replace(',', '.'), currency);
      const cashCurrency = state.snapshot.accounts.find(account => account.id === form.cashAccountId)?.currency;
      const cashAmount = cashCurrency && cashCurrency !== currency
        ? parseMoney((form.cashAmount ?? '').trim().replace(',', '.'), cashCurrency)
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

  return (
    <SafeAreaView style={dashboard.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={dashboard.content} keyboardShouldPersistTaps="handled">
        <Link href="/explore" style={dashboard.sectionLink}>{t('‹ Indietro')}</Link>
        <Text accessibilityRole="header" style={dashboard.title}>{t(payable ? 'Da pagare' : 'Prestiti concessi')}</Text>
        {state.status === 'loading' && <Text style={dashboard.muted}>{t('Apertura archivio…')}</Text>}
        {state.status === 'error' && <>
          <Text accessibilityRole="alert" style={controls.warning}>{t('Impossibile aprire l’archivio locale.')}</Text>
          <LedgerAction label={t('Riprova')} onPress={retry} />
        </>}
        {snapshot && !form && <LedgerAction label={t(payable ? 'Nuovo debito' : 'Nuovo credito personale')} primary onPress={() => {
          setError(false);
          setForm({ id: randomUUID(), kind: 'new', name: '', person: '', currency: 'EUR', amount: '', date: today() });
        }} />}
        {form && (
          <View style={dashboard.panel}>
            <Text accessibilityRole="header" style={dashboard.heading}>{t(form.kind === 'new' ? (payable ? 'Nuovo debito' : 'Nuovo credito personale') : (payable ? 'Registra pagamento' : 'Registra incasso'))}</Text>
            {form.kind === 'new' && (
              <>
                <LedgerField label={t(payable ? 'Nome debito' : 'Nome credito')} value={form.name} editable={!busy} onChangeText={name => setForm({ ...form, name })} />
                <LedgerField label={t(payable ? 'Creditore' : 'Debitore')} value={form.person} editable={!busy} onChangeText={person => setForm({ ...form, person })} />
                <CurrencyPicker value={form.currency} disabled={busy} onChange={code => setForm({ ...form, currency: code, cashAccountId: undefined, cashAmount: undefined })} />
              </>
            )}
            <LedgerField label={t('Importo · {0}', currency ?? '')} value={form.amount} inputMode="decimal" editable={!busy}
              onChangeText={amount => setForm({ ...form, amount })} />
            <LedgerField label={t('Data contabile')} value={form.date} editable={!busy} onChangeText={date => setForm({ ...form, date })} />
            <Text style={dashboard.muted}>{t((form.kind === 'new') === payable ? 'Conto di accredito del prestito' : 'Conto di addebito')}</Text>
            <View style={controls.row}>
              {form.kind === 'new' && <LedgerAction label={t(payable ? 'Debito già esistente' : 'Credito già esistente')} selected={!form.cashAccountId} disabled={busy}
                onPress={() => setForm({ ...form, cashAccountId: undefined, cashAmount: undefined })} />}
              {eligible.map(account => <LedgerAction key={account.id} label={account.name}
                selected={account.id === form.cashAccountId} disabled={busy}
                onPress={() => setForm({ ...form, cashAccountId: account.id, cashAmount: undefined })} />)}
            </View>
            {needsCashAmount && (
              <LedgerField label={t('Importo sul conto · {0}', cashCurrency)} value={form.cashAmount ?? ''} inputMode="decimal" editable={!busy}
                onChangeText={cashAmount => setForm({ ...form, cashAmount })} />
            )}
            {form.kind === 'payment' && eligible.length === 0 && <Text style={dashboard.muted}>{t('Aggiungi un conto per registrare il pagamento.')}</Text>}
            {error && <Text accessibilityRole="alert" style={controls.warning}>{t('Salvataggio non riuscito. Controlla importo, data e residuo.')}</Text>}
            <LedgerAction label={t('Salva')} primary disabled={busy || !form.amount.trim() || Boolean(needsCashAmount && !form.cashAmount?.trim())
              || (form.kind === 'new' ? !form.name.trim() || !form.person.trim() : !form.cashAccountId)} onPress={submit} />
            <LedgerAction label={t('Annulla')} disabled={busy} onPress={() => { setError(false); setForm(undefined); }} />
          </View>
        )}
        {loans?.length === 0 && <Text style={dashboard.muted}>{t(payable ? 'Nessun debito registrato.' : 'Nessun credito registrato.')}</Text>}
        {snapshot && loans?.map(debt => {
          const account = snapshot.accounts.find(item => item.id === debt.account_id);
          const balance = snapshot.balances.get(debt.account_id);
          if (!account || !balance) return null;
          const remaining = balance.minorUnits * (payable ? -1 : 1);
          const person = snapshot.reimbursements.people.find(item => item.id === debt.person_id);
          return (
            <View key={account.id} style={dashboard.panel}>
              <Text accessibilityRole="header" style={dashboard.heading}>{account.name}</Text>
              <Text style={dashboard.muted}>{person?.name}</Text>
              <Text style={dashboard.amount}>{remaining > 0
                ? t('Residuo · {0}', formatDelta({ ...balance, minorUnits: remaining }).replace(/^\+/, ''))
                : remaining < 0 ? t('Saldo eccedente · {0}', formatDelta(balance)) : t('Saldato')}</Text>
              <Link href={{ pathname: '/archive', params: { account: account.id, origin: 'loans' } }} style={dashboard.sectionLink}>{t('Movimenti del conto')}</Link>
              {!form && remaining > 0 && !account.archived && <LedgerAction label={t(payable ? 'Registra pagamento' : 'Registra incasso')} onPress={() => {
                setError(false);
                setForm({ id: randomUUID(), kind: 'payment', loanId: account.id, cashAccountId: '', amount: '', date: today() });
              }} />}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
