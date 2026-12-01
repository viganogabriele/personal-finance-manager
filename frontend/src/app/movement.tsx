import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { randomUUID } from 'expo-crypto';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { currencyDecimals, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import type { LedgerArchive, ManualMovement } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { palette, today } from '@/features/local-ledger/presentation';

const movementTypes = { expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento' } as const;
type Kind = keyof typeof movementTypes;
type ArchiveSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

function recentCategory(snapshot: ArchiveSnapshot | undefined, type: 'expense' | 'income', accountId: string) {
  const match = snapshot?.entries.find(({ movement }) =>
    movement.type === type && movement.accountId === accountId,
  )?.movement;
  if (!match || (match.type !== 'expense' && match.type !== 'income')) return '';
  return snapshot?.categories.find(item => item.id === match.categoryId)?.name ?? '';
}

export default function MovementScreen() {
  const { t, amountInput, decimalSeparator, dateFormat } = useLedgerPresentation();
  const router = useRouter();
  const { id, duplicate, account, origin } = useLocalSearchParams<{ id?: string; duplicate?: string; account?: string; origin?: string }>();
  const duplicateMode = duplicate === '1';
  const editing = Boolean(id && !duplicateMode);
  const [archive, setArchive] = useState<LedgerArchive | null>();
  const [data, setData] = useState<ArchiveSnapshot>();
  const [revision, setRevision] = useState<number>();
  const [type, setType] = useState<Kind>('expense');
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [amount, setAmount] = useState('');
  const [destinationAmount, setDestinationAmount] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [note, setNote] = useState('');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(Boolean(id));
  const categoryEdited = useRef(false);
  const [accountPicker, setAccountPicker] = useState<'source' | 'destination'>();
  const [newAccount, setNewAccount] = useState(false);
  const [accountName, setAccountName] = useState('');
  const [accountCurrency, setAccountCurrency] = useState<CurrencyCode>('EUR');
  const [accountType, setAccountType] = useState<'asset' | 'liability'>('asset');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState(false);
  const operation = useRef(false);
  const newMovementId = useRef<string | undefined>(undefined);
  const newAccountId = useRef<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const store = await getLocalArchive();
        const snapshot = await store?.snapshot();
        if (!active) return;
        setArchive(store);
        if (!snapshot) return;
        const entry = id ? snapshot.entries.find(row => row.movement.id === id) : undefined;
        if (id && (!entry || entry.movement.type === 'opening' || entry.movement.type === 'adjustment')) {
          setError('Il movimento è stato rimosso oppure appartiene alla riconciliazione.');
          return;
        }
        setData(snapshot);
        if (entry) {
          const { movement } = entry;
          setRevision(entry.revision);
          setDate(duplicateMode ? today() : movement.date);
          setNote(movement.note ?? '');
          setTag(entry.tag);
          if (movement.type === 'transfer') {
            setType(movement.type);
            setAccountId(movement.fromAccountId);
            setDestinationId(movement.toAccountId);
            setAmount(amountInput(movement.fromAmount));
            setDestinationAmount(amountInput(movement.toAmount));
          } else if (movement.type === 'expense' || movement.type === 'income') {
            setType(movement.type);
            setAccountId(movement.accountId);
            setAmount(amountInput(movement.amount));
            setCategory(snapshot.categories.find(item => item.id === movement.categoryId)?.name ?? '');
          }
        } else {
          const selected = snapshot.accounts.find(item => item.id === account && !item.archived);
          const recent = snapshot.entries.find(({ movement }) =>
            movement.type === 'expense' && snapshot.accounts.some(item => item.id === movement.accountId && !item.archived),
          )?.movement;
          const suggestedAccount = selected?.id ?? (recent?.type === 'expense' ? recent.accountId
            : snapshot.accounts.find(item => !item.archived)?.id ?? '');
          setAccountId(suggestedAccount);
          setCategory(recentCategory(snapshot, 'expense', suggestedAccount));
        }
      } catch {
        if (active) setError('Impossibile aprire l’archivio locale.');
      }
    })();
    return () => { active = false; };
  }, [account, duplicateMode, id]);

  async function run(work: (store: LedgerArchive) => Promise<void>, message: string) {
    if (!archive || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work(archive);
    } catch {
      setError(message);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  function selectType(next: Kind) {
    if (type === next) return;
    setType(next);
    setCategoryOpen(false);
    categoryEdited.current = false;
    setCategory(next === 'transfer' ? '' : recentCategory(data, next, accountId));
  }

  const available = data?.accounts.filter(item => !item.archived || item.id === accountId || item.id === destinationId) ?? [];
  const source = available.find(item => item.id === accountId);
  const destination = available.find(item => item.id === destinationId);
  const selectableCategories = data?.categories.filter(item => item.type === type) ?? [];

  function changeAccount(item: LedgerAccount) {
    if (accountPicker === 'destination') {
      setDestinationId(item.id);
    } else {
      setAccountId(item.id);
      if (!id && !categoryEdited.current && type !== 'transfer') setCategory(recentCategory(data, type, item.id));
    }
    setAccountPicker(undefined);
  }

  function saveAccount() {
    void run(async store => {
      newAccountId.current ??= randomUUID();
      const item = { id: newAccountId.current, name: accountName, currency: accountCurrency, type: accountType };
      await store.saveAccount(item);
      const snapshot = await store.snapshot();
      setData(snapshot);
      changeAccount({ ...item, archived: false });
      setNewAccount(false);
      setAccountName('');
      newAccountId.current = undefined;
    }, t('Inserisci un nome per il conto e riprova.'));
  }

  function returnToLedger() {
    if (origin && router.canGoBack()) {
      router.back();
      return;
    }
    router.dismissTo(origin === 'home' ? '/' : origin === 'movements' ? '/movements' : '/archive');
  }

  function save() {
    void run(async store => {
      if (!source || (type === 'transfer' && (!destination || source.id === destination.id))) {
        setError(t('Scegli i conti del movimento. Per un trasferimento, usa due conti diversi.'));
        return;
      }
      newMovementId.current ??= randomUUID();
      const details = {
        id: editing && id ? id : newMovementId.current,
        date: parseAccountingDate(date.trim()),
        note,
      };
      const money = parseMoney(amount.trim().replace(',', '.'), source.currency);
      let movement: ManualMovement;
      if (type === 'transfer' && destination) {
        movement = {
          ...details, type, fromAccountId: source.id, toAccountId: destination.id, fromAmount: money,
          toAmount: source.currency === destination.currency
            ? money : parseMoney(destinationAmount.trim().replace(',', '.'), destination.currency),
        };
      } else if (type === 'expense' || type === 'income') {
        movement = { ...details, type, accountId: source.id, amount: money };
      } else {
        return;
      }
      await store.saveMovement(movement, tag, category, editing ? revision : undefined);
      returnToLedger();
    }, t('Salvataggio non riuscito. Controlla data, importi positivi e conti. Se il movimento è cambiato, riaprilo e riprova.'));
  }

  function saveAsDraft() {
    void run(async store => {
      newMovementId.current ??= randomUUID();
      if (amount.trim() && !source) throw new Error('Choose a currency account');
      const draftId = await store.captureDraft({
        externalId: newMovementId.current, source: 'manual',
        details: {
          date: date.trim() ? parseAccountingDate(date.trim()) : null,
          amount: source && amount.trim() ? parseMoney(amount.trim().replace(',', '.'), source.currency) : null,
          accountId: source?.id ?? null, merchant: '', category, note,
        },
      });
      router.dismissTo({ pathname: '/drafts', params: { id: draftId } });
    }, t('Impossibile salvare la bozza. Controlla conto, importo e data.'));
  }

  let dateLabel = date;
  try {
    dateLabel = dateFormat.format(new Date(`${parseAccountingDate(date)}T00:00:00Z`));
  } catch {
    // Keep an incomplete date visible while it is being edited.
  }
  const detailsLabel = t(detailsOpen ? 'Nascondi dettagli' : 'Aggiungi dettagli');

  const loanOpening = data?.personalLoans.some(loan => loan.account_id === id);
  const canSave = Boolean(source && amount.trim() && (type !== 'transfer' || (
    destination && source.id !== destination.id && (source.currency === destination.currency || destinationAmount.trim())
  )));

  return (
    <SafeAreaView style={controls.screen}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.layout} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[controls.content, styles.form]} keyboardShouldPersistTaps="handled">
          <LedgerAction label={t('‹ Indietro')} onPress={returnToLedger} disabled={busy} />
          <Text accessibilityRole="header" style={controls.title}>{editing ? t('Dettaglio movimento') : duplicateMode ? t('Duplica movimento') : t('Nuovo movimento')}</Text>
          {data && (
            <>
              <View style={controls.row}>
                {Object.entries(movementTypes).map(([value, label]) => (
                  <LedgerAction key={value} label={t(label)} selected={type === value} disabled={busy}
                    onPress={() => selectType(value as Kind)} />
                ))}
              </View>
              <View style={styles.amount}>
                <LedgerField label={source ? t('Importo · {0}', source.currency) : t('Importo')} value={amount}
                  onChangeText={setAmount} inputMode="decimal" placeholder={source && !currencyDecimals[source.currency] ? '0' : `0${decimalSeparator}${'0'.repeat(source ? currencyDecimals[source.currency] : 2)}`} editable={!busy}
                  autoFocus={!editing && Platform.OS !== 'web'} style={styles.amountInput} />
              </View>
              <View style={controls.card}>
                <Text style={controls.secondary}>{type === 'transfer' ? t('Conto di partenza') : t('Conto')}</Text>
                <LedgerAction label={source ? `${source.name} · ${source.currency}` : t('Scegli conto')} disabled={busy}
                  onPress={() => setAccountPicker(accountPicker === 'source' ? undefined : 'source')} />
                {type === 'transfer' && (
                  <>
                    <Text style={controls.secondary}>{t('Conto di destinazione')}</Text>
                    <LedgerAction label={destination ? `${destination.name} · ${destination.currency}` : t('Scegli destinazione')} disabled={busy}
                      onPress={() => setAccountPicker(accountPicker === 'destination' ? undefined : 'destination')} />
                    {source && destination && source.currency !== destination.currency && (
                      <LedgerField label={t('Importo ricevuto · {0}', destination.currency)} inputMode="decimal" value={destinationAmount}
                        onChangeText={setDestinationAmount} editable={!busy} />
                    )}
                  </>
                )}
                {(accountPicker || available.length === 0) && (
                  <>
                    {accountPicker && available.filter(item =>
                      item.id !== (accountPicker === 'destination' ? accountId : type === 'transfer' ? destinationId : null),
                    ).map(item => <LedgerAction key={item.id} label={t('Usa {0} · {1}', item.name, item.currency)}
                      disabled={busy} onPress={() => changeAccount(item)} />)}
                    <LedgerAction label={t('Crea conto')} disabled={busy} onPress={() => setNewAccount(!newAccount)} />
                  </>
                )}
                {newAccount && (
                  <>
                    <LedgerField label={t('Nome conto')} value={accountName} onChangeText={setAccountName} editable={!busy} />
                    <CurrencyPicker value={accountCurrency} onChange={setAccountCurrency} disabled={busy} />
                    <View style={controls.row}>
                      <LedgerAction label={t('Attività')} selected={accountType === 'asset'} disabled={busy} onPress={() => setAccountType('asset')} />
                      <LedgerAction label={t('Passività')} selected={accountType === 'liability'} disabled={busy} onPress={() => setAccountType('liability')} />
                    </View>
                    <LedgerAction label={t('Salva conto')} disabled={busy} onPress={saveAccount} />
                  </>
                )}
              </View>
              {type !== 'transfer' && (
                <>
                  <LedgerField label={t('Categoria')} value={category} onChangeText={value => {
                    categoryEdited.current = true;
                    setCategory(value);
                  }} editable={!busy} />
                  {selectableCategories.length > 0 && (
                    <LedgerAction label={categoryOpen ? t('Chiudi categorie') : t('Categorie esistenti')} disabled={busy}
                      onPress={() => setCategoryOpen(!categoryOpen)} />
                  )}
                  {categoryOpen && <View style={controls.row}>{selectableCategories.map(item => (
                    <LedgerAction key={item.id} label={item.name} disabled={busy} onPress={() => {
                      categoryEdited.current = true;
                      setCategory(item.name);
                      setCategoryOpen(false);
                    }} />
                  ))}</View>}
                </>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel={detailsLabel} accessibilityHint={dateLabel}
                accessibilityState={{ expanded: detailsOpen, disabled: busy }}
                disabled={busy} onPress={() => setDetailsOpen(value => !value)} style={styles.details}>
                <Text style={controls.link}>{detailsLabel}</Text>
                <Text style={controls.secondary}>{dateLabel}</Text>
              </Pressable>
              {detailsOpen && (
                <View style={controls.card}>
                  <LedgerField label={t('Data contabile')} value={date} onChangeText={setDate} placeholder={t('AAAA-MM-GG')} editable={!busy} />
                  <LedgerField label="Tag" value={tag} onChangeText={setTag} editable={!busy} />
                  <LedgerField label={t('Nota')} value={note} onChangeText={setNote} editable={!busy} multiline />
                </View>
              )}
              {!editing && type === 'expense' && (
                <LedgerAction label={t('Salva come bozza')} disabled={busy} onPress={saveAsDraft} />
              )}
              {editing && id && (
                <>
                  {data.entries.some(row => row.movement.id === id && row.movement.type === 'expense') && (
                    <Link href={{ pathname: '/reimbursements', params: { expense: id } }} style={controls.link}>
                      {t('Quote da rimborsare')}
                    </Link>
                  )}
                  <LedgerAction label={t('Duplica')} disabled={busy} onPress={() => router.push({ pathname: '/movement', params: { id, duplicate: '1' } })} />
                  {!loanOpening && <LedgerAction label={pendingDelete ? t('Mantieni movimento') : t('Elimina movimento')} disabled={busy}
                    onPress={() => setPendingDelete(!pendingDelete)} />}
                  {pendingDelete && revision !== undefined && (
                    <LedgerAction label={t('Conferma eliminazione')} disabled={busy} onPress={() => void run(async store => {
                      await store.deleteMovement(id, revision);
                      returnToLedger();
                    }, t('Impossibile eliminare il movimento. Potrebbe essere stato modificato o collegato.'))} />
                  )}
                </>
              )}
            </>
          )}
          {archive === null && <Text style={controls.secondary}>{t('L’inserimento è disponibile nell’app mobile.')}</Text>}
          {!data && error && <Text accessibilityRole="alert" style={controls.warning}>{t(error)}</Text>}
          {archive === undefined && !error && <Text style={controls.secondary}>{t('Apertura archivio…')}</Text>}
        </ScrollView>
        {data && (
          <View style={styles.footer}>
            <View style={styles.footerInner}>
              {error && <Text accessibilityRole="alert" style={controls.warning}>{t(error)}</Text>}
              <LedgerAction label={editing ? t('Salva modifiche') : t('Salva movimento')} primary disabled={busy || !canSave} onPress={save} />
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  layout: { flex: 1 },
  form: { paddingBottom: 16 },
  amount: { ...controls.card, padding: 14 },
  amountInput: { fontSize: 32, fontWeight: '700', fontVariant: ['tabular-nums'] },
  details: { ...controls.action, backgroundColor: palette.panel, flexDirection: 'row', flexWrap: 'wrap',
    justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
  footerInner: { ...controls.content, paddingVertical: 8, gap: 6 },
});
