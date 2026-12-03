import { subscribeToArchiveChanges } from '@/features/local-ledger/archive-changes';
import { availablePhoto, releasePhoto } from '@/features/receipts/photo';
import { ReceiptImage } from '@/features/receipts/review';
import { DatePicker } from '@/ui/date-picker';
import { color, space, type as typography } from '@/ui/theme';
import { normalizeAmountInput, shortDate } from '@/ui/format';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { DeviceEventEmitter, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { merchantKey } from '@/domain/ledger/merchant-rule';
import type { MerchantRule } from '@/domain/ledger/merchant-rule';
import { matchesExpense } from '@/domain/ledger/payment-draft';
import type { DraftDetails, PaymentDraft } from '@/domain/ledger/payment-draft';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { accountOptions, categoryOptions } from '@/features/pickers/options';
import { SelectField } from '@/ui/picker';
import { notifyDraftsChanged } from '@/features/local-ledger/use-pending-drafts';
import { DraftCard } from '@/features/local-ledger/draft-card';
import type { DraftConfirmation } from '@/features/local-ledger/draft-card';
import type { Preferences } from '@/domain/ledger/preferences';
import { today as todayText } from '@/features/local-ledger/presentation';
import { walletDraftsUpdated } from '@/features/local-ledger/wallet-intake';
import { Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, ErrorState, Field, Inset, ListRow, LoadingState, PageHeader, Screen } from '@/ui/components';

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
  const [preferences, setPreferences] = useState<Preferences>({});
  const [skipRule, setSkipRule] = useState(false);
  const [photos, setPhotos] = useState<Record<string, string>>({});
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
  const [openFailed, setOpenFailed] = useState(false);
  /** Bumped by "Riprova" when the queue could not be opened. */
  const [attempt, setAttempt] = useState(0);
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
        const saved = await store.loadPreferences();
        const attachments = await Promise.all(records.filter(draft => draft.source === 'receipt' && draft.status === 'pending')
          .map(async draft => {
            const reference = await store.receiptPhoto('draft', draft.id);
            return [draft.id, reference && availablePhoto(reference)] as const;
          }));
        if (!active) return;
        setPhotos(Object.fromEntries(attachments.filter((entry): entry is readonly [string, string] => Boolean(entry[1]))));
        setPreferences(saved);
        setDrafts(records);
        setData(snapshot);
        setRules(localRules);
        setOpenFailed(false);
        const initial = records.find(draft => draft.id === id && draft.status === 'pending');
        if (initialLoad && initial) open(initial);
      } catch {
        if (active) setOpenFailed(true);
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
    // Only the route id reloads the queue: `open` is recreated on every render and would resubscribe each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, attempt]));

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
      notifyDraftsChanged();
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
    const { cardAlias, tag } = drafts.find(draft => draft.id === selected)?.details ?? {};
    return {
      date: date.trim() ? parseAccountingDate(date.trim()) : null,
      amount: amount.trim() ? parseMoney(normalizeAmountInput(amount, language, currency), currency) : null,
      accountId: accountId || null, merchant, note, ...(tag ? { tag } : {}), category: effectiveCategory, ...(cardAlias ? { cardAlias } : {}),
    };
  }

  let candidates: Data['entries'] = [];
  try {
    const details = toDetails();
    const linked = new Set(drafts.flatMap(draft => draft.movementId ? [draft.movementId] : []));
    candidates = data?.entries.filter(({ movement }) => !linked.has(movement.id) && matchesExpense(details, movement, drafts.find(draft => draft.id === selected)?.source === 'receipt' ? 2 : 0)) ?? [];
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

  function confirmCard(draft: PaymentDraft, choice: DraftConfirmation) {
    void run(async store => {
      const details = { ...draft.details, accountId: choice.accountId, category: choice.category, date: draft.details.date ?? parseAccountingDate(todayText()) };
      const movementId = await store.resolveDraft(draft.id, details, undefined, choice.categoryId);
      let refundFailed = false;
      if (choice.refund && details.amount) {
        try {
          await store.saveReimbursementShare(movementId, choice.refund.personId, moneyFromMinorUnits(choice.refund.minorUnits, details.amount.currency));
        } catch {
          refundFailed = true;
        }
      }
      setStatus(refundFailed ? t('Spesa registrata, ma il rimborso no. Aggiungilo dal movimento.') : t('Spesa registrata.'));
    }, t('Controlla importo, data, conto e categoria. La spesa da abbinare deve corrispondere alla bozza.'));
  }

  async function discard(store: LedgerArchive, id: string) {
    const photo = await store.receiptPhoto('draft', id);
    await store.discardDraft(id);
    if (photo) releasePhoto(photo);
    if (selected === id) setSelected(undefined);
    setStatus(t('Bozza scartata.'));
  }

  const pendingDrafts = drafts.filter(draft => draft.status === 'pending');
  const handled = drafts.filter(draft => draft.status !== 'pending');

  const list = (
<View key="drafts" style={[styles.stack, !selection && styles.grid]}>
            {openFailed ? (
              <View style={!selection && styles.full}>
                <ErrorState title={t('Impossibile aprire la coda locale.')} onRetry={() => { setOpenFailed(false); setAttempt(value => value + 1); }} />
              </View>
            ) : !data && archive !== null ? (
              <View style={!selection && styles.full}><LoadingState summary={false} rows={2} /></View>
            ) : pendingDrafts.length === 0 && (
              <Card style={!selection && styles.full}><EmptyState icon="inbox" title={t('Niente da confermare')}
                body={t('I pagamenti da rivedere compaiono qui. Puoi salvarne una bozza da Nuovo movimento.')}
                action={data?.accounts.some(account => !account.archived)
                  ? <Button label={t('Nuova spesa')} icon="plus" variant="secondary" compact href="/movement" /> : undefined} /></Card>
            )}
            {data && pendingDrafts.map((draft, index) => (
              <View key={draft.id} style={!selection && styles.cell}><DraftCard draft={draft} position={index + 1} total={pendingDrafts.length} snapshot={data}
                rules={rules} preferences={preferences} busy={busy} photo={photos[draft.id]}
                onConfirm={choice => confirmCard(draft, choice)}
                onEdit={() => open(draft)}
                onDiscard={() => void run(store => discard(store, draft.id), t('Impossibile scartare la bozza.'))} /></View>
            ))}
            {handled.length > 0 && <Card style={!selection && styles.full}>
              <CardHeader icon="inbox" title={t('Già gestite')} />
              {handled.map(draft => (
                <ListRow key={draft.id} icon="inbox" title={draft.details.merchant || draft.details.note || t('Spesa')}
                  subtitle={`${t(states[draft.status])}${draft.details.date ? ` · ${shortDate(draft.details.date, language)}` : ''}`}
                  right={draft.details.amount ? <Amount value={draft.details.amount} /> : undefined}
                  href={draft.movementId ? { pathname: '/movement', params: { id: draft.movementId } } : undefined} />
              ))}
            </Card>}
            </View>
  );

  return (
    <Screen tabBar={false} maxWidth={1000}>
        <PageHeader title={t('Da rivedere')} subtitle={t('Bozze da confermare prima che cambino i saldi')}
          back={() => (router.canGoBack() ? router.back() : router.dismissTo('/'))} />
        {archive === null && <Text style={typography.caption}>{t('La coda locale è disponibile nell’app mobile.')}</Text>}
        {!!error && <Text accessibilityRole="alert" style={styles.warning}>{t(error)}</Text>}
        {!!status && <Text accessibilityLiveRegion="polite" style={typography.body}>{status}</Text>}
        {archive && (
          !selection ? list : <Columns ratios={[1, 1.3]}>{[
            list,
            selection && (
              <Card key="review">
                <CardHeader icon="edit" title={t('Rivedi spesa')} />
                {photos[selection.id] && <ReceiptImage uri={photos[selection.id]} height={200} />}
                <Field label={t('Esercente')} value={merchant} onChangeText={value => { setMerchant(value); setSkipRule(false); }} editable={!busy} />
                <Field label={t('Importo')} value={amount} inputMode="decimal" onChangeText={setAmount} editable={!busy} />
                <CurrencyPicker value={currency} disabled={busy} onChange={code => { setCurrency(code); setAccountId(''); }} />
                <Text style={typography.label}>{t('Data contabile')}</Text>
                <DatePicker label={t('Data contabile')} value={date} onChange={setDate} />
                {eligibleAccounts.length > 0 && (
                  <SelectField label={t('Conto di addebito')} value={accountId} placeholder={t('Scegli un conto')} disabled={busy}
                    onChange={id => { setAccountId(id); setMatchId(''); }} options={accountOptions(eligibleAccounts)} />
                )}
                {eligibleAccounts.length === 0 && <Button href="/movement" variant="secondary" compact label={t('Apri Nuovo movimento per creare un conto')} />}
                <SelectField label={t('Categoria')} value={selectedCategory?.id} placeholder={effectiveCategory || t('Scegli una categoria')} disabled={busy}
                  options={categoryOptions(expenseCategories)} onChange={id => {
                    const item = expenseCategories.find(candidate => candidate.id === id);
                    if (item) { setCategory(item.name); setSkipRule(true); }
                  }} />
                {suggested && (
                  <Inset>
                    <Text style={typography.caption}>{t('Regola locale ·')} {suggested.label} → {suggested.categoryName}</Text>
                    <Button variant="secondary" compact label={t('Ignora suggerimento')} disabled={busy} onPress={() => setSkipRule(true)} />
                  </Inset>
                )}
                {selectedCategory && !!merchantKey(merchant) && localRule?.category_id !== selectedCategory.id && (
                  <Button variant="secondary" compact label={t('Ricorda per questo esercente o alias')} disabled={busy} onPress={() => void run(async store => {
                    await store.saveMerchantRule(merchant, selectedCategory.id);
                    setStatus(t('Regola locale salvata.'));
                  }, t('Scegli una categoria di spesa già presente nel registro.'))} />
                )}
                {localRule && (
                  <Button variant="secondary" compact label={t('Rimuovi regola locale')} disabled={busy} onPress={() => void run(async store => {
                    await store.removeMerchantRule(merchant);
                    setStatus(t('Regola locale rimossa.'));
                  }, t('Impossibile rimuovere la regola.'))} />
                )}
                <Field label={t('Nota')} value={note} onChangeText={setNote} editable={!busy} multiline />
                {candidates.length > 0 && (
                  <Inset>
                    <Text style={typography.caption}>{t('Spese già registrate compatibili')}</Text>
                    {candidates.map(({ movement }) => movement.type === 'expense' && (
                      <Chip key={movement.id} selected={matchId === movement.id}
                        label={`${shortDate(movement.date, language)} · ${data?.accounts.find(account => account.id === movement.accountId)?.name} · ${movement.note || t('Spesa')}`}
                        onPress={() => { if (!busy) setMatchId(movement.id); }} />
                    ))}
                    <Button variant="secondary" compact label={t('Abbina alla spesa selezionata')} disabled={busy || !candidates.some(item => item.movement.id === matchId)}
                      onPress={() => resolve(matchId)} />
                  </Inset>
                )}
                <Button variant="secondary" compact label={t('Salva correzioni')} disabled={busy} onPress={() => void run(async store => {
                  await store.saveDraft(selection.id, toDetails());
                  setStatus(t('Bozza aggiornata.'));
                }, t('Controlla la data e l’importo.'))} />
                <Button label={t('Conferma spesa')} disabled={busy || !accountId || !amount || !date}
                  onPress={() => resolve()} />
                <Button variant="ghost" compact label={t('Scarta bozza')} disabled={busy} onPress={() => void run(store => discard(store, selection.id), t('Impossibile scartare la bozza.'))} />
              </Card>
            ),
          ]}</Columns>
        )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  full: { width: '100%' },
  cell: { flexGrow: 1, flexBasis: 360, minWidth: 0, maxWidth: 560 },
  selected: { borderColor: color.textSecondary },
  warning: { ...typography.caption, color: color.warning },
});
