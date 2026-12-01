import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { DatePicker } from '@/ui/date-picker';
import { space } from '@/ui/theme';
import { normalizeAmountInput } from '@/ui/format';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useRef, useState } from 'react';
import { DeviceEventEmitter, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { merchantKey } from '@/domain/ledger/merchant-rule';
import type { MerchantRule } from '@/domain/ledger/merchant-rule';
import { matchesExpense } from '@/domain/ledger/payment-draft';
import type { DraftDetails, PaymentDraft } from '@/domain/ledger/payment-draft';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { today } from '@/features/local-ledger/presentation';
import { walletDraftsUpdated } from '@/features/local-ledger/wallet-intake';
import { Amount, Columns, PageHeader, Screen } from '@/ui/components';

const states = { pending: 'Da rivedere', confirmed: 'Registrata', matched: 'Abbinata', discarded: 'Scartata' };
type Data = Awaited<ReturnType<LedgerArchive['snapshot']>>;

export default function DraftsScreen() {
  const { t, amountInput, language } = useLedgerPresentation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [archive, setArchive] = useState<LedgerArchive | null>();
  const [data, setData] = useState<Data>();
  const [drafts, setDrafts] = useState<PaymentDraft[]>([]);
  const [rules, setRules] = useState<MerchantRule[]>([]);
  const [skipRule, setSkipRule] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [merchant, setMerchant] = useState('');
  const [note, setNote] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [accountId, setAccountId] = useState('');
  const [matchId, setMatchId] = useState('');
  const [status, setStatus] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  function open(draft: PaymentDraft) {
    const { details } = draft;
    setSelected(draft.id);
    setMerchant(details.merchant);
    setNote(details.note);
    setCategory(details.category);
    setSkipRule(false);
    setAmount(details.amount ? amountInput(details.amount) : '');
    setDate(details.date ?? '');
    setCurrency(details.amount?.currency ?? 'EUR');
    setAccountId(details.accountId ?? '');
    setMatchId('');
    setError(undefined);
  }

  useFocusEffect(useCallback(() => {
    let active = true;
    async function read(initialLoad = false) {
      try {
        const store = await getLocalArchive();
        if (!active) return;
        setArchive(store);
        if (!store) return;
        const records = await store.listDrafts();
        const snapshot = await store.snapshot();
        const localRules = await store.listMerchantRules();
        if (!active) return;
        setDrafts(records);
        setData(snapshot);
        setRules(localRules);
        const initial = records.find(draft => draft.id === id && draft.status === 'pending');
        if (initialLoad && initial) open(initial);
      } catch {
        if (active) setError('Impossibile aprire la coda locale.');
      }
    }
    void read(true);
    const stop = subscribeToArchiveChanges(() => void read());
    const subscription = DeviceEventEmitter.addListener(walletDraftsUpdated, () => {
      void getLocalArchive().then(store => store?.listDrafts()).then(records => {
        if (active && records) setDrafts(records);
      }).catch(() => {});
    });
    return () => { active = false; stop(); subscription.remove(); };
  }, [id]));

  async function run(action: (store: LedgerArchive) => Promise<void>, failure: string) {
    if (!archive || working.current) return;
    working.current = true;
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    try {
      await action(archive);
      setDrafts(await archive.listDrafts());
      setData(await archive.snapshot());
      setRules(await archive.listMerchantRules());
    } catch {
      setError(failure);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const localRule = rules.find(rule => rule.merchant_key === merchantKey(merchant));
  const suggested = !skipRule && !category.trim() ? localRule : undefined;
  const effectiveCategory = suggested?.categoryName ?? category;
  const expenseCategories = data?.categories.filter(item => item.type === 'expense') ?? [];
  const selectedCategory = expenseCategories.find(item => item.name === effectiveCategory.trim());

  function toDetails(): DraftDetails {
    const cardAlias = drafts.find(draft => draft.id === selected)?.details.cardAlias;
    return {
      date: date.trim() ? parseAccountingDate(date.trim()) : null,
      amount: amount.trim() ? parseMoney(normalizeAmountInput(amount, language, currency), currency) : null,
      accountId: accountId || null, merchant, note, category: effectiveCategory, ...(cardAlias ? { cardAlias } : {}),
    };
  }

  let candidates: Data['entries'] = [];
  try {
    const details = toDetails();
    const linked = new Set(drafts.flatMap(draft => draft.movementId ? [draft.movementId] : []));
    candidates = data?.entries.filter(({ movement }) => !linked.has(movement.id) && matchesExpense(details, movement)) ?? [];
  } catch {
    // While the form is incomplete, no match is offered.
  }
  const selection = drafts.find(draft => draft.id === selected && draft.status === 'pending');
  const eligibleAccounts = data?.accounts.filter(account => account.currency === currency && !account.archived) ?? [];

  function resolve(existingMovementId?: string) {
    if (!selection) return;
    void run(async store => {
      await store.resolveDraft(selection.id, toDetails(), existingMovementId, suggested?.category_id);
      setSelected(undefined);
      setStatus(existingMovementId ? t('Bozza abbinata alla spesa esistente.') : t('Spesa registrata.'));
    }, t('Controlla importo, data, conto e categoria. La spesa da abbinare deve corrispondere alla bozza.'));
  }

  return (
    <Screen tabBar={false} maxWidth={900}>
        <PageHeader title={t('Da rivedere')} subtitle={t('Bozze da confermare prima che cambino i saldi')}
          back={() => (router.canGoBack() ? router.back() : router.dismissTo('/'))} />
        {archive === null && <Text style={controls.secondary}>{t('La coda locale è disponibile nell’app mobile.')}</Text>}
        {error && <Text accessibilityRole="alert" style={controls.warning}>{t(error)}</Text>}
        {status && <Text accessibilityLiveRegion="polite" style={controls.body}>{status}</Text>}
        {archive && (
          <Columns ratios={[1, 1.3]}>{[
            <View key="drafts" style={{ gap: space.md }}>
            {drafts.length === 0 && <Text style={controls.body}>{t('Nessuna bozza. Puoi salvarne una da Nuovo movimento.')}</Text>}
            {drafts.map(draft => (
              <View key={draft.id} style={controls.card}>
                <Text style={controls.secondary}>{draft.source === 'wallet' ? 'Wallet' : t('Inserimento manuale')} · {t(states[draft.status])}</Text>
                <Text style={controls.body}>{draft.details.merchant || draft.details.note || t('Spesa')}</Text>
                {draft.details.cardAlias && <Text style={controls.secondary}>{t('Carta ·')} {draft.details.cardAlias}</Text>}
                {draft.details.amount ? <Amount value={draft.details.amount} /> : <Text style={controls.body}>{t('Importo da completare')}</Text>}
                {!draft.details.amount && draft.original.reportedAmount && (
                  <Text style={controls.secondary}>{t('Dati ricevuti ·')} {draft.original.reportedAmount} {draft.original.reportedCurrency}</Text>
                )}
                {draft.status === 'pending' && <LedgerAction label={t('Rivedi bozza')} selected={selected === draft.id}
                  disabled={busy} onPress={() => open(draft)} />}
                {draft.movementId && (
                  <Link href={{ pathname: '/movement', params: { id: draft.movementId } }} style={controls.link}>{t('Apri spesa collegata')}</Link>
                )}
              </View>
            ))}
            </View>,
            selection && (
              <View key="review" style={controls.card}>
                <Text accessibilityRole="header" style={controls.heading}>{t('Rivedi spesa')}</Text>
                <LedgerField label={t('Esercente')} value={merchant} onChangeText={value => { setMerchant(value); setSkipRule(false); }} editable={!busy} />
                <LedgerField label={t('Importo')} value={amount} inputMode="decimal" onChangeText={setAmount} editable={!busy} />
                <CurrencyPicker value={currency} disabled={busy} onChange={code => { setCurrency(code); setAccountId(''); }} />
                <DatePicker label={t('Data contabile')} value={date} onChange={setDate} />
                <Text style={controls.secondary}>{t('Conto di addebito')}</Text>
                <View style={controls.row}>
                  {eligibleAccounts.map(account => (
                    <LedgerAction key={account.id} label={account.name} selected={accountId === account.id} disabled={busy}
                      onPress={() => { setAccountId(account.id); setMatchId(''); }} />
                  ))}
                </View>
                {eligibleAccounts.length === 0 && <Link href="/movement" style={controls.link}>{t('Apri Nuovo movimento per creare un conto')}</Link>}
                <LedgerField label={t('Categoria')} value={effectiveCategory} onChangeText={value => {
                  setCategory(value); setSkipRule(true);
                }} editable={!busy} />
                {suggested && (
                  <View>
                    <Text style={controls.secondary}>{t('Regola locale ·')} {suggested.label} → {suggested.categoryName}</Text>
                    <LedgerAction label={t('Ignora suggerimento')} disabled={busy} onPress={() => setSkipRule(true)} />
                  </View>
                )}
                {expenseCategories.length > 0 && (
                  <View style={controls.row}>{expenseCategories.map(item => (
                    <LedgerAction key={item.id} label={item.name} selected={item.id === selectedCategory?.id}
                      disabled={busy} onPress={() => { setCategory(item.name); setSkipRule(true); }} />
                  ))}</View>
                )}
                {selectedCategory && merchantKey(merchant) && localRule?.category_id !== selectedCategory.id && (
                  <LedgerAction label={t('Ricorda per questo esercente o alias')} disabled={busy} onPress={() => void run(async store => {
                    await store.saveMerchantRule(merchant, selectedCategory.id);
                    setStatus(t('Regola locale salvata.'));
                  }, t('Scegli una categoria di spesa già presente nel registro.'))} />
                )}
                {localRule && (
                  <LedgerAction label={t('Rimuovi regola locale')} disabled={busy} onPress={() => void run(async store => {
                    await store.removeMerchantRule(merchant);
                    setStatus(t('Regola locale rimossa.'));
                  }, t('Impossibile rimuovere la regola.'))} />
                )}
                <LedgerField label={t('Nota')} value={note} onChangeText={setNote} editable={!busy} multiline />
                {candidates.length > 0 && (
                  <View>
                    <Text style={controls.secondary}>{t('Spese già registrate compatibili')}</Text>
                    {candidates.map(({ movement }) => movement.type === 'expense' && (
                      <LedgerAction key={movement.id} selected={matchId === movement.id} disabled={busy}
                        label={`${movement.date} · ${data?.accounts.find(account => account.id === movement.accountId)?.name} · ${movement.note || t('Spesa')}`}
                        onPress={() => setMatchId(movement.id)} />
                    ))}
                    <LedgerAction label={t('Abbina alla spesa selezionata')} disabled={busy || !candidates.some(item => item.movement.id === matchId)}
                      onPress={() => resolve(matchId)} />
                  </View>
                )}
                <LedgerAction label={t('Salva correzioni')} disabled={busy} onPress={() => void run(async store => {
                  await store.saveDraft(selection.id, toDetails());
                  setStatus(t('Bozza aggiornata.'));
                }, t('Controlla la data e l’importo.'))} />
                <LedgerAction label={t('Conferma spesa')} primary disabled={busy || !accountId || !amount || !date}
                  onPress={() => resolve()} />
                <LedgerAction label={t('Scarta bozza')} disabled={busy} onPress={() => void run(async store => {
                  await store.discardDraft(selection.id);
                  setSelected(undefined);
                  setStatus(t('Bozza scartata.'));
                }, t('Impossibile scartare la bozza.'))} />
              </View>
            ),
          ]}</Columns>
        )}
    </Screen>
  );
}
