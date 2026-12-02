import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { currencyDecimals, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { categoryLook } from '@/features/categories/appearance';
import { accountAppearance } from '@/features/insights/rows';
import type { LedgerArchive, ManualMovement } from '@/features/local-ledger/archive';
import { CurrencyPicker } from '@/features/local-ledger/currency-picker';
import { getLocalArchive } from '@/features/local-ledger/database';
import { today } from '@/features/local-ledger/presentation';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { Button, Chip, Field, IconBadge, IconButton, Segmented, useLayout } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { normalizeAmountInput, currencySymbol } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, font, type as typography } from '@/ui/theme';

const movementTypes = { expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento' } as const;
type Kind = keyof typeof movementTypes;
type ArchiveSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

function recentCategory(snapshot: ArchiveSnapshot | undefined, type: 'expense' | 'income', accountId: string) {
  const match = snapshot?.entries.find(({ movement }) =>
    movement.type === type && movement.accountId === accountId,
  )?.movement;
  if (!match || (match.type !== 'expense' && match.type !== 'income')) return '';
  return snapshot?.categories.find(item => item.id === match.categoryId && !item.archived)?.name ?? '';
}

/** Categories of a kind, most used first, so the grid shows the likely ones on top. */
function rankedCategories(snapshot: ArchiveSnapshot | undefined, kind: 'expense' | 'income') {
  if (!snapshot) return [];
  const usage = new Map<string, number>();
  for (const { movement } of snapshot.entries) {
    if (movement.type === kind && movement.categoryId) usage.set(movement.categoryId, (usage.get(movement.categoryId) ?? 0) + 1);
  }
  return snapshot.categories.filter(item => item.type === kind && !item.archived)
    .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.name.localeCompare(b.name));
}

export default function MovementScreen() {
  const { t, amountInput, decimalSeparator, language } = useLedgerPresentation();
  const router = useRouter();
  const { desktop, ready } = useLayout();
  const { id, duplicate, account, origin, categoryId } = useLocalSearchParams<{ id?: string; duplicate?: string; account?: string; origin?: string; categoryId?: string }>();
  const duplicateMode = duplicate === '1';
  const editing = Boolean(id && !duplicateMode);
  const [archive, setArchive] = useState<LedgerArchive | null>();
  const [data, setData] = useState<ArchiveSnapshot>();
  const [version, setVersion] = useState<{ revision: number; generation: number }>();
  const [type, setType] = useState<Kind>('expense');
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [amount, setAmount] = useState('');
  const [destinationAmount, setDestinationAmount] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [note, setNote] = useState('');
  const [newCategory, setNewCategory] = useState(false);
  const categoryEdited = useRef(false);
  const [accountPicker, setAccountPicker] = useState<'source' | 'destination'>();
  const [newAccount, setNewAccount] = useState(false);
  const [accountName, setAccountName] = useState('');
  const [accountCurrency, setAccountCurrency] = useState<CurrencyCode>('EUR');
  const [accountType, setAccountType] = useState<'asset' | 'liability'>('asset');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState(false);
  const operation = useRef(false);
  const newMovementId = useRef<string | undefined>(undefined);
  const newAccountId = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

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
          setVersion({ revision: entry.revision, generation: snapshot.generation });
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
            setCategory(snapshot.categories.find(item => item.id === movement.categoryId && (!duplicateMode || !item.archived))?.name ?? '');
          }
        } else {
          const selected = snapshot.accounts.find(item => item.id === account && !item.archived);
          const recent = snapshot.entries.find(({ movement }) =>
            movement.type === 'expense' && snapshot.accounts.some(item => item.id === movement.accountId && !item.archived),
          )?.movement;
          const suggestedAccount = selected?.id ?? (recent?.type === 'expense' ? recent.accountId
            : snapshot.accounts.find(item => !item.archived)?.id ?? '');
          setAccountId(suggestedAccount);
          const tile = snapshot.categories.find(c => c.id === categoryId && !c.archived);
          setType(tile?.type ?? 'expense');
          categoryEdited.current = Boolean(tile);
          setCategory(tile?.name ?? recentCategory(snapshot, 'expense', suggestedAccount));
        }
      } catch {
        if (active) setError('Impossibile aprire l’archivio locale.');
      }
    })();
    return () => { active = false; };
    // amountInput follows the language: changing it must not reload the form and drop what the person typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, categoryId, duplicateMode, id]);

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
    setNewCategory(false);
    categoryEdited.current = false;
    setCategory(next === 'transfer' ? '' : recentCategory(data, next, accountId));
  }

  const available = data?.accounts.filter(item => !item.archived || item.id === accountId || item.id === destinationId) ?? [];
  const source = available.find(item => item.id === accountId);
  const destination = available.find(item => item.id === destinationId);
  const categories = type === 'transfer' ? [] : rankedCategories(data, type);
  const decimals = source ? currencyDecimals[source.currency] : 2;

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

  function close() {
    if (duplicateMode) {
      // The duplicate was opened from the original's detail: return past both screens.
      router.dismissTo(origin === 'movements' ? '/movements' : origin === 'archive' ? '/archive' : '/');
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.dismissTo(origin === 'movements' ? '/movements' : origin === 'archive' ? '/archive' : '/');
  }

  function press(key: string) {
    setAmount(current => {
      if (key === 'back') return current.slice(0, -1);
      if (key === 'sep') {
        if (decimals === 0 || current.includes(decimalSeparator)) return current;
        return (current || '0') + decimalSeparator;
      }
      const [, fraction] = current.split(decimalSeparator);
      if (fraction !== undefined && fraction.length >= decimals) return current;
      if (current === '0') return key;
      if (current.replace(decimalSeparator, '').length >= 16) return current;
      return current + key;
    });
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
      let money;
      let received;
      try {
        money = parseMoney(normalizeAmountInput(amount, language, source.currency), source.currency);
        if (type === 'transfer' && destination && source.currency !== destination.currency) {
          received = parseMoney(normalizeAmountInput(destinationAmount, language, destination.currency), destination.currency);
        }
        if (money.minorUnits <= 0 || (received && received.minorUnits <= 0)) throw new Error('Expected positive amounts');
      } catch {
        setError(t('Inserisci un importo positivo con {0} come separatore decimale e senza separatori delle migliaia.', decimalSeparator));
        return;
      }
      let movement: ManualMovement;
      if (type === 'transfer' && destination) {
        movement = {
          ...details, type, fromAccountId: source.id, toAccountId: destination.id, fromAmount: money,
          toAmount: received ?? money,
        };
      } else if (type === 'expense' || type === 'income') {
        movement = { ...details, type, accountId: source.id, amount: money };
      } else {
        return;
      }
      await store.saveMovement(movement, tag, category, editing ? version?.revision : undefined, version?.generation);
      close();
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
          amount: source && amount.trim() ? parseMoney(normalizeAmountInput(amount, language, source.currency), source.currency) : null,
          accountId: source?.id ?? null, merchant: '', category, note,
        },
      });
      router.dismissTo({ pathname: '/drafts', params: { id: draftId } });
    }, t('Impossibile salvare la bozza. Controlla conto, importo e data.'));
  }

  const loanOpening = data?.personalLoans.some(loan => loan.account_id === id);
  const canSave = Boolean(source && amount.trim() && (!editing || version) && (type !== 'transfer' || (
    destination && source.id !== destination.id && (source.currency === destination.currency || destinationAmount.trim())
  )));
  const title = t(ready && editing ? 'Modifica movimento' : ready && duplicateMode ? 'Duplica movimento' : 'Nuovo movimento');
  const symbol = source ? currencySymbol(source.currency) : '';

  const amountBlock = (
    <View style={styles.amountBlock}>
      <Text style={typography.label}>{type === 'transfer' ? t('Importo trasferito') : t(type === 'expense' ? 'Quanto hai speso?' : 'Quanto hai ricevuto?')}</Text>
      {desktop ? (
        <View style={styles.amountRow}>
          <TextInput value={amount} onChangeText={setAmount} inputMode="decimal" autoFocus placeholder={`0${decimals ? decimalSeparator + '0'.repeat(decimals) : ''}`}
            placeholderTextColor={color.textMuted} accessibilityLabel={t('Importo')} onSubmitEditing={() => canSave && save()}
            style={[styles.amountText, styles.amountInput, { width: amountFieldWidth(amount || `0${decimals ? decimalSeparator + '0'.repeat(decimals) : ''}`) }]} />
          <Text style={[styles.amountText, styles.currency]}>{symbol}</Text>
        </View>
      ) : (
        <View style={styles.amountRow} accessibilityLabel={`${t('Importo')} ${amount || '0'} ${source?.currency ?? ''}`}>
          <Text style={[styles.amountText, !amount && { color: color.textMuted }]} numberOfLines={1} adjustsFontSizeToFit>
            {amount || `0${decimals ? decimalSeparator + '0'.repeat(decimals) : ''}`}
          </Text>
          <Text style={[styles.amountText, styles.currency]}>{symbol}</Text>
        </View>
      )}
    </View>
  );

  const accountBlock = (
    <View style={{ gap: 8 }}>
      <View style={styles.accountRow}>
        <AccountPill label={type === 'transfer' ? t('Da') : t('Conto')} account={source} placeholder={t('Scegli conto')}
          active={accountPicker === 'source'} onPress={() => setAccountPicker(accountPicker === 'source' ? undefined : 'source')} />
        {type === 'transfer' && (
          <>
            <Icon name="forward" size={16} tint={color.textSecondary} />
            <AccountPill label={t('A')} account={destination} placeholder={t('Scegli destinazione')}
              active={accountPicker === 'destination'} onPress={() => setAccountPicker(accountPicker === 'destination' ? undefined : 'destination')} />
          </>
        )}
      </View>
      {(accountPicker || available.length === 0) && (
        <View style={styles.picker}>
          {available.filter(item => item.id !== (accountPicker === 'destination' ? accountId : type === 'transfer' ? destinationId : null))
            .map(item => {
              const look = accountAppearance(item);
              const selected = item.id === (accountPicker === 'destination' ? destinationId : accountId);
              return <Chip key={item.id} label={`${item.name} · ${item.currency}`} icon={look.icon} tint={look.color} selected={selected}
                onPress={() => changeAccount(item)} />;
            })}
          <Chip label={t('Nuovo conto')} icon="plus" onPress={() => setNewAccount(!newAccount)} selected={newAccount} />
        </View>
      )}
      {newAccount && (
        <View style={styles.subCard}>
          <Field label={t('Nome conto')} value={accountName} onChangeText={setAccountName} editable={!busy} />
          <CurrencyPicker value={accountCurrency} onChange={setAccountCurrency} disabled={busy} />
          <Segmented value={accountType} onChange={setAccountType}
            options={[{ value: 'asset', label: t('Attività') }, { value: 'liability', label: t('Passività') }]} />
          <Button label={t('Salva conto')} variant="light" compact disabled={busy} onPress={saveAccount} />
        </View>
      )}
      {type === 'transfer' && source && destination && source.currency !== destination.currency && (
        <Field label={t('Importo ricevuto · {0}', destination.currency)} inputMode="decimal" value={destinationAmount}
          onChangeText={setDestinationAmount} editable={!busy} />
      )}
    </View>
  );

  const categoryBlock = type !== 'transfer' && (
    <View style={{ gap: 10 }}>
      <Text style={typography.label}>{t('Categoria')}</Text>
      {editing && data?.categories.some(item => item.archived && item.name === category && item.type === type) && (
        <Text style={typography.caption}>{t('Categoria archiviata · {0}', category)}</Text>
      )}
      <View style={styles.grid}>
        {categories.map(item => {
          const look = categoryLook(item);
          const selected = item.name === category && !newCategory;
          return (
            <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.name} accessibilityState={{ selected }} aria-selected={selected}
              onPress={() => { categoryEdited.current = true; setNewCategory(false); setCategory(item.name); }}
              style={[styles.tile, selected && { borderColor: look.color, backgroundColor: color.surfaceRaised }]}>
              <IconBadge icon={look.icon} tint={selected ? color.white : look.color} size={40} background={selected ? look.color : undefined} />
              <Text numberOfLines={1} style={[styles.tileText, selected && { color: color.text }]}>{item.name}</Text>
            </Pressable>
          );
        })}
        <Pressable accessibilityRole="button" accessibilityLabel={t('Nuova categoria')} onPress={() => { setNewCategory(true); setCategory(''); }}
          style={[styles.tile, newCategory && { borderColor: color.textSecondary }]}>
          <IconBadge icon="plus" tint={color.textSecondary} size={40} background={color.surfaceRaised} />
          <Text numberOfLines={1} style={styles.tileText}>{t('Nuova')}</Text>
        </Pressable>
      </View>
      {newCategory && (
        <Field placeholder={t('Nome della nuova categoria')} value={category} autoFocus
          onChangeText={value => { categoryEdited.current = true; setCategory(value); }} editable={!busy} />
      )}
    </View>
  );

  const detailsBlock = (
    <View style={{ gap: 10 }}>
      <DatePicker value={date} onChange={setDate} />
      <Field placeholder={t('Nota (facoltativa)')} value={note} onChangeText={setNote} editable={!busy} accessibilityLabel={t('Nota')} />
      <Field placeholder={t('Tag (facoltativo)')} value={tag} onChangeText={setTag} editable={!busy} accessibilityLabel="Tag" />
    </View>
  );

  const extraActions = data && (
    <View style={styles.extra}>
      {!editing && type === 'expense' && <Button label={t('Salva come bozza')} variant="ghost" compact disabled={busy} onPress={saveAsDraft} />}
      {editing && !!id && (
        <>
          {data.entries.some(row => row.movement.id === id && row.movement.type === 'expense') && (
            <Button label={t('Quote da rimborsare')} icon="people" variant="secondary" compact href={{ pathname: '/reimbursements', params: { expense: id } }} />
          )}
          <Button label={t('Duplica')} icon="copy" variant="secondary" compact disabled={busy}
            onPress={() => router.push({ pathname: '/movement', params: { id, duplicate: '1', origin } })} />
          {!loanOpening && !pendingDelete && <Button label={t('Elimina')} icon="trash" variant="danger" compact disabled={busy} onPress={() => setPendingDelete(true)} />}
          {pendingDelete && version && (
            <>
              <Button label={t('Conferma eliminazione')} icon="trash" variant="danger" compact disabled={busy} onPress={() => void run(async store => {
                await store.deleteMovement(id, version.revision, version.generation);
                close();
              }, t('Impossibile eliminare il movimento. Potrebbe essere stato modificato o collegato.'))} />
              <Button label={t('Annulla')} variant="ghost" compact onPress={() => setPendingDelete(false)} />
            </>
          )}
        </>
      )}
    </View>
  );

  const keypad = !desktop && !keyboardOpen && data && (
    <View style={styles.keypad}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'sep', '0', 'back'].map(key => (
        <Pressable key={key} accessibilityRole="button" disabled={busy}
          accessibilityLabel={key === 'back' ? t('Cancella') : key === 'sep' ? t('Virgola') : key}
          onPress={() => press(key)} onLongPress={key === 'back' ? () => setAmount('') : undefined}
          style={({ pressed }) => [styles.key, pressed && { backgroundColor: color.surfacePressed }]}>
          {key === 'back' ? <Icon name="backspace" size={22} tint={color.text} />
            : <Text style={styles.keyText}>{key === 'sep' ? decimalSeparator : key}</Text>}
        </Pressable>
      ))}
    </View>
  );

  const saveButton = data && (
    <View style={{ gap: 6 }}>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>}
      <Button label={editing ? t('Salva modifiche') : t('Salva')} icon="check" disabled={busy || !canSave} onPress={save} />
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.frame, desktop && styles.frameDesktop]}>
          <View style={styles.topBar}>
            <IconButton icon="close" label={t('Chiudi')} onPress={close} />
            <Text accessibilityRole="header" style={typography.heading}>{title}</Text>
            <View style={{ width: 40 }} />
          </View>
          {data && (
            <View style={{ paddingHorizontal: 16 }}>
              <Segmented value={type} onChange={selectType}
                options={(Object.keys(movementTypes) as Kind[]).map(value => ({ value, label: t(movementTypes[value]) }))} />
            </View>
          )}
          <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {!data && (
              <Text style={typography.caption}>
                {archive === null ? t('L’inserimento è disponibile nell’app mobile.') : error ? t(error) : t('Apertura archivio…')}
              </Text>
            )}
            {data && (desktop ? (
              <View style={styles.desktopColumns}>
                <View style={styles.desktopColumn}>{amountBlock}{accountBlock}{detailsBlock}</View>
                <View style={styles.desktopColumn}>{categoryBlock}{extraActions}</View>
              </View>
            ) : (
              <>
                {amountBlock}
                {accountBlock}
                {categoryBlock}
                {detailsBlock}
                {extraActions}
              </>
            ))}
          </ScrollView>
          {data && (
            <View style={styles.footer}>
              {keypad}
              {saveButton}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function AccountPill({ label, account, placeholder, active, onPress }: {
  label: string;
  account?: LedgerAccount;
  placeholder: string;
  active: boolean;
  onPress: () => void;
}) {
  const look = account ? accountAppearance(account) : undefined;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${account?.name ?? placeholder}`} accessibilityState={{ expanded: active }}
      onPress={onPress} style={[styles.pill, active && { borderColor: color.textSecondary }]}>
      {look && <IconBadge icon={look.icon} tint={look.color} size={30} />}
      <View style={{ flexShrink: 1 }}>
        <Text style={typography.caption}>{label}</Text>
        <Text style={typography.bodyStrong} numberOfLines={1}>{account ? `${account.name}` : placeholder}</Text>
      </View>
      <Icon name={active ? 'close' : 'more'} size={14} tint={color.textSecondary} />
    </Pressable>
  );
}

/** The desktop amount field grows with the number so the currency symbol stays next to it (54 px tabular digits). */
function amountFieldWidth(text: string) {
  return Math.min(460, Math.max(2, text.length) * 31 + 6);
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  frame: { flex: 1, width: '100%', alignSelf: 'center', gap: 12 },
  frameDesktop: { maxWidth: 980, marginVertical: 24, backgroundColor: color.surface, borderRadius: 28, borderWidth: 1,
    borderColor: color.border, overflow: 'hidden', paddingTop: 8 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 6 },
  body: { padding: 16, gap: 20, paddingBottom: 24 },
  desktopColumns: { flexDirection: 'row', gap: 28 },
  desktopColumn: { flex: 1, gap: 20, minWidth: 0 },
  amountBlock: { alignItems: 'center', gap: 6, paddingVertical: 6 },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, justifyContent: 'center', maxWidth: '100%' },
  amountText: { fontFamily: font.semibold, fontSize: 54, color: color.text, letterSpacing: -2, fontVariant: ['tabular-nums'] },
  amountInput: { textAlign: 'right', padding: 0, borderWidth: 0, outlineStyle: 'none' } as object,
  currency: { color: color.textSecondary, fontSize: 34 },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pill: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 16,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  picker: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  subCard: { gap: 10, padding: 12, borderRadius: 16, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' },
  tile: { alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 16, borderWidth: 1,
    borderColor: 'transparent', width: '23%' },
  tileText: { fontFamily: font.medium, fontSize: 11, color: color.textSecondary, textAlign: 'center' },
  extra: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  footer: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 10, borderTopWidth: 1, borderTopColor: color.border,
    backgroundColor: color.bg },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, columnGap: '2%' } as object,
  key: { width: '32%', height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surface },
  keyText: { fontFamily: font.medium, fontSize: 24, color: color.text },
  error: { fontFamily: font.regular, fontSize: 13, color: color.negative },
});
