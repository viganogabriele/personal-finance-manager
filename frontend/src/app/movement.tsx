import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { currencyDecimals, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import type { Preferences } from '@/domain/ledger/preferences';
import { categoryLook } from '@/features/categories/appearance';
import { accountAppearance } from '@/features/insights/rows';
import type { LedgerArchive, ManualMovement } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { today } from '@/features/local-ledger/presentation';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import {
  evaluateAmountExpression, hasOperator, minorUnitsToDecimal, normalizeTypedExpression, pressCalculatorKey,
} from '@/features/quick-add/calculator';
import { Keypad } from '@/features/quick-add/keypad';
import { joinNoteAndTags, splitNoteAndTags } from '@/features/quick-add/note-tags';
import { Button, IconBadge, IconButton, Segmented, useLayout } from '@/ui/components';
import { CalendarGrid } from '@/ui/date-picker';
import { currencySymbol, dayLabel, normalizeAmountInput, shiftDay, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { color, font, radius, type as typography, withAlpha } from '@/ui/theme';
import { showToast } from '@/ui/toast';

const movementTypes = { expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento' } as const;
type Kind = keyof typeof movementTypes;
type Panel = 'main' | 'account' | 'destination' | 'category' | 'date';
type ArchiveSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

const titles = { expense: 'Nuova spesa', income: 'Nuova entrata', transfer: 'Nuovo trasferimento' } as const;
const saveLabels = { expense: 'Salva spesa', income: 'Salva entrata', transfer: 'Salva trasferimento' } as const;
const savedMessages = { expense: 'Spesa salvata', income: 'Entrata salvata', transfer: 'Trasferimento salvato' } as const;

function recentCategory(snapshot: ArchiveSnapshot | undefined, type: 'expense' | 'income', accountId: string) {
  const match = snapshot?.entries.find(({ movement }) =>
    movement.type === type && movement.accountId === accountId,
  )?.movement;
  if (!match || (match.type !== 'expense' && match.type !== 'income')) return '';
  return snapshot?.categories.find(item => item.id === match.categoryId && !item.archived)?.name ?? '';
}

/** The category used last for this kind (saved preference), else the one used last on this account. */
function suggestedCategory(snapshot: ArchiveSnapshot | undefined, preferences: Preferences, type: 'expense' | 'income', accountId: string) {
  const saved = preferences[type === 'expense' ? 'last_category_expense' : 'last_category_income'];
  const match = snapshot?.categories.find(item => item.id === saved && item.type === type && !item.archived);
  return match?.name ?? recentCategory(snapshot, type, accountId);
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

/** "sab 28 nov": the short weekday and date shown on the date chip. */
function chipDate(date: string, language: 'it' | 'en') {
  return `${dayLabel(date, language).split(/[ ,]+/)[0].slice(0, 3).toLowerCase()} ${shortDate(date, language)}`;
}

export default function MovementScreen() {
  const { t, amountInput, decimalSeparator, language } = useLedgerPresentation();
  const router = useRouter();
  const { desktop, ready } = useLayout();
  const { height } = useWindowDimensions();
  const { id, duplicate, account, origin, categoryId, kind: startKind, from, to } = useLocalSearchParams<{ id?: string; duplicate?: string; account?: string; origin?: string; categoryId?: string; kind?: string; from?: string; to?: string }>();
  const duplicateMode = duplicate === '1';
  const editing = Boolean(id && !duplicateMode);
  const [archive, setArchive] = useState<LedgerArchive | null>();
  const [data, setData] = useState<ArchiveSnapshot>();
  const [version, setVersion] = useState<{ revision: number; generation: number }>();
  const [preferences, setPreferences] = useState<Preferences>({});
  const [type, setType] = useState<Kind>('expense');
  const [panel, setPanel] = useState<Panel>('main');
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [amount, setAmount] = useState('');
  const [destinationAmount, setDestinationAmount] = useState('');
  const [category, setCategory] = useState('');
  const [noteText, setNoteText] = useState('');
  const [newCategory, setNewCategory] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState(false);
  const operation = useRef(false);
  const newMovementId = useRef<string | undefined>(undefined);
  const keypadRules = useRef({ separator: decimalSeparator, decimals: 2 });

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
        const saved = (await store?.loadPreferences()) ?? {};
        if (!active) return;
        setArchive(store);
        if (!snapshot) return;
        setPreferences(saved);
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
          setNoteText(joinNoteAndTags(movement.note ?? '', entry.tag));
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
          // Account: the one the person came from, then the default from the settings, then the last used.
          const active = (accountId: string | undefined) => snapshot.accounts.find(item => item.id === accountId && !item.archived)?.id;
          const recent = snapshot.entries.find(({ movement }) =>
            movement.type === 'expense' && snapshot.accounts.some(item => item.id === movement.accountId && !item.archived),
          )?.movement;
          const suggestedAccount = active(account) ?? active(saved.default_account)
            ?? (recent?.type === 'expense' ? recent.accountId : snapshot.accounts.find(item => !item.archived)?.id ?? '');
          if (startKind === 'transfer') {
            // Opened from an account's Ricarica / Preleva / Trasferisci: the two accounts come with the link.
            setType('transfer');
            setAccountId(active(from) ?? suggestedAccount);
            setDestinationId(active(to) ?? '');
            return;
          }
          setAccountId(suggestedAccount);
          const tile = snapshot.categories.find(c => c.id === categoryId && !c.archived);
          const kind = tile?.type ?? 'expense';
          setType(kind);
          setCategory(tile?.name ?? suggestedCategory(snapshot, saved, kind, suggestedAccount));
        }
      } catch {
        if (active) setError('Impossibile aprire l’archivio locale.');
      }
    })();
    return () => { active = false; };
    // amountInput follows the language: changing it must not reload the form and drop what the person typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, categoryId, duplicateMode, id, startKind, from, to]);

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
    setCategory(next === 'transfer' ? '' : suggestedCategory(data, preferences, next, accountId));
  }

  const available = data?.accounts.filter(item => !item.archived || item.id === accountId || item.id === destinationId) ?? [];
  const source = available.find(item => item.id === accountId);
  const destination = available.find(item => item.id === destinationId);
  const categories = type === 'transfer' ? [] : rankedCategories(data, type);
  const currency: CurrencyCode = source?.currency ?? 'EUR';
  const decimals = currencyDecimals[currency];
  keypadRules.current = { separator: decimalSeparator, decimals };

  const press = useCallback((key: string) => {
    setAmount(current => pressCalculatorKey(current, key, keypadRules.current.separator, keypadRules.current.decimals));
  }, []);
  const clearAmount = useCallback(() => setAmount(''), []);

  function chooseAccount(item: LedgerAccount) {
    if (panel === 'destination') setDestinationId(item.id);
    else setAccountId(item.id);
    setPanel('main');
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

  const total = evaluateAmountExpression(amount, language, currency);
  const loanOpening = data?.personalLoans.some(loan => loan.account_id === id);
  const canSave = Boolean(source && total !== undefined && total > 0 && (!editing || version) && (type !== 'transfer' || (
    destination && source.id !== destination.id && (source.currency === destination.currency || destinationAmount.trim())
  )));

  function save() {
    if (!canSave) return;
    void run(async store => {
      if (!source || (type === 'transfer' && (!destination || source.id === destination.id))) {
        setError(t('Scegli i conti del movimento. Per un trasferimento, usa due conti diversi.'));
        return;
      }
      newMovementId.current ??= randomUUID();
      const { note, tag } = splitNoteAndTags(noteText);
      const details = {
        id: editing && id ? id : newMovementId.current,
        date: parseAccountingDate(date.trim()),
        note,
      };
      let money;
      let received;
      try {
        if (total === undefined || total <= 0) throw new Error('Expected a positive amount');
        money = parseMoney(minorUnitsToDecimal(total, source.currency), source.currency);
        if (type === 'transfer' && destination && source.currency !== destination.currency) {
          received = parseMoney(normalizeAmountInput(destinationAmount, language, destination.currency), destination.currency);
        }
        if (received && received.minorUnits <= 0) throw new Error('Expected positive amounts');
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
      if (!editing) await announceSaved(store, movement.id);
      close();
    }, t('Salvataggio non riuscito. Controlla data, importi positivi e conti. Se il movimento è cambiato, riaprilo e riprova.'));
  }

  /** Remembers the category for the next entry and offers to take the new movement back. */
  async function announceSaved(store: LedgerArchive, movementId: string) {
    try {
      const snapshot = await store.snapshot();
      if (type !== 'transfer') {
        const used = snapshot.categories.find(item => item.name === category && item.type === type && !item.archived);
        if (used) await store.savePreference(type === 'expense' ? 'last_category_expense' : 'last_category_income', used.id);
      }
      const entry = snapshot.entries.find(row => row.movement.id === movementId);
      showToast(t(savedMessages[type]), entry && {
        label: t('Annulla'),
        onPress: () => {
          store.deleteMovement(movementId, entry.revision, snapshot.generation)
            .catch(() => showToast(t('Impossibile annullare. Eliminalo dai movimenti.')));
        },
      });
    } catch {
      showToast(t(savedMessages[type]));
    }
  }

  function saveAsDraft() {
    void run(async store => {
      newMovementId.current ??= randomUUID();
      if (!source) throw new Error('Choose a currency account');
      const { note } = splitNoteAndTags(noteText);
      const draftId = await store.captureDraft({
        externalId: newMovementId.current, source: 'manual',
        details: {
          date: date.trim() ? parseAccountingDate(date.trim()) : null,
          amount: total !== undefined && total > 0 ? parseMoney(minorUnitsToDecimal(total, source.currency), source.currency) : null,
          accountId: source.id, merchant: '', category, note,
        },
      });
      router.dismissTo({ pathname: '/drafts', params: { id: draftId } });
    }, t('Impossibile salvare la bozza. Controlla conto, importo e data.'));
  }

  // Desktop: Enter saves and Esc closes (or leaves the open sub-page).
  const shortcuts = useRef({ save, close, panel, setPanel });
  shortcuts.current = { save, close, panel, setPanel };
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    function onKey(event: KeyboardEvent) {
      const { save: doSave, close: doClose, panel: current, setPanel: setCurrent } = shortcuts.current;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (current === 'main') doClose(); else setCurrent('main');
      } else if (event.key === 'Enter' && current === 'main') {
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, [role="button"], [role="tab"], a')) return;
        event.preventDefault();
        doSave();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const title = ready && editing ? t('Modifica movimento') : ready && duplicateMode ? t('Duplica movimento') : t(titles[type]);
  const symbol = currencySymbol(currency);
  const expression = hasOperator(amount.replace(/^[+−×÷]/, ''));
  const placeholder = `0${decimals ? decimalSeparator + '0'.repeat(decimals) : ''}`;
  const [whole, fraction] = (amount || '0').split(decimalSeparator);
  const amountSize = amount.length <= 8 ? 54 : amount.length <= 11 ? 44 : amount.length <= 15 ? 36 : 30;
  const sourceLook = source ? accountAppearance(source) : undefined;
  const destinationLook = destination ? accountAppearance(destination) : undefined;
  const selectedCategory = categories.find(item => item.name === category);
  const categoryAppearance = selectedCategory ? categoryLook(selectedCategory) : { icon: 'other' as const, color: color.textSecondary };
  const todayDate = today();
  const dateLabel = date === todayDate ? t('Oggi, {0}', chipDate(date, language))
    : date === shiftDay(todayDate, -1) ? t('Ieri, {0}', chipDate(date, language)) : chipDate(date, language);

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" numberOfLines={1} style={[typography.heading, { flex: 1 }]}>{title}</Text>
      {!editing && !duplicateMode && type === 'expense' && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Salva come bozza')} disabled={busy} onPress={saveAsDraft} hitSlop={6}>
          <Text style={styles.headerLink}>{t('Bozza')}</Text>
        </Pressable>
      )}
      {editing && !!id && (
        <>
          <IconButton icon="copy" label={t('Duplica')} disabled={busy}
            onPress={() => router.replace({ pathname: '/movement', params: { id, duplicate: '1', origin } })} />
          {!loanOpening && <IconButton icon="trash" label={t('Elimina')} disabled={busy || pendingDelete} onPress={() => setPendingDelete(true)} />}
        </>
      )}
      <IconButton icon="close" label={t('Chiudi')} onPress={close} />
    </View>
  );

  const tiles = (
    <View style={styles.tiles}>
      <PickTile label={type === 'transfer' ? t('Da') : t('Dal conto')} value={source?.name ?? t('Scegli conto')}
        accessibilityLabel={`${t('Conto')}: ${source?.name ?? t('Scegli conto')}`}
        icon={sourceLook?.icon ?? 'bank'} tint={sourceLook?.color ?? color.textSecondary} onPress={() => setPanel('account')} />
      {type === 'transfer' ? (
        <PickTile label={t('A')} value={destination?.name ?? t('Scegli destinazione')}
          accessibilityLabel={`${t('A')}: ${destination?.name ?? t('Scegli destinazione')}`}
          icon={destinationLook?.icon ?? 'bank'} tint={destinationLook?.color ?? color.textSecondary} onPress={() => setPanel('destination')} />
      ) : (
        <PickTile label={t('Categoria')} value={category || t('Scegli categoria')}
          accessibilityLabel={`${t('Categoria')}: ${category || t('Scegli categoria')}`}
          icon={categoryAppearance.icon} tint={categoryAppearance.color} onPress={() => setPanel('category')} />
      )}
    </View>
  );

  const amountBlock = (
    <View style={styles.amountBlock}>
      <View style={styles.amountRow} accessibilityLabel={desktop ? undefined : `${t('Importo')} ${amount || '0'} ${currency}`}>
        {desktop ? (
          <TextInput value={amount} onChangeText={text => setAmount(normalizeTypedExpression(text).slice(0, 24))} inputMode="decimal" autoFocus
            placeholder={placeholder} placeholderTextColor={color.textMuted} accessibilityLabel={t('Importo')}
            onSubmitEditing={save}
            style={[styles.amountText, styles.amountInput, { fontSize: amountSize, width: amountFieldWidth(amount || placeholder, amountSize) }]} />
        ) : expression ? (
          <Text style={[styles.amountText, { fontSize: amountSize }]} numberOfLines={1}>{amount}</Text>
        ) : (
          <Text style={[styles.amountText, { fontSize: amountSize }, !amount && { color: color.textMuted }]} numberOfLines={1}>
            {amount ? whole : '0'}
            {decimals > 0 && <Text style={{ color: color.textSecondary }}>{decimalSeparator}{(fraction ?? '').padEnd(decimals, '0')}</Text>}
          </Text>
        )}
        <Text style={[styles.amountText, styles.currency]}>{symbol}</Text>
      </View>
      <Text style={styles.preview} numberOfLines={1}>
        {expression && total !== undefined ? `= ${amountInput({ currency, minorUnits: total })} ${symbol}` : ' '}
      </Text>
    </View>
  );

  const noteField = (
    <View style={styles.noteField}>
      <Icon name="note" size={16} tint={color.textSecondary} />
      <TextInput value={noteText} onChangeText={setNoteText} editable={!busy} placeholder={t('Nota o #etichetta')} placeholderTextColor={color.textMuted}
        accessibilityLabel={t('Nota')} returnKeyType="done" onSubmitEditing={save} autoCapitalize="sentences" style={styles.noteInput} />
    </View>
  );

  const received = type === 'transfer' && source && destination && source.currency !== destination.currency && (
    <View style={styles.noteField}>
      <Icon name="transfer" size={16} tint={color.textSecondary} />
      <TextInput value={destinationAmount} onChangeText={setDestinationAmount} inputMode="decimal" editable={!busy}
        placeholder={t('Importo ricevuto · {0}', destination.currency)} placeholderTextColor={color.textMuted}
        accessibilityLabel={t('Importo ricevuto · {0}', destination.currency)} style={styles.noteInput} />
    </View>
  );

  const chips = (
    <View style={styles.chips}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Data')} accessibilityHint={dateLabel} onPress={() => setPanel('date')} style={styles.chip}>
        <Icon name="calendar" size={15} tint={color.textSecondary} />
        <Text style={styles.chipText} numberOfLines={1}>{dateLabel}</Text>
        <Icon name="forward" size={12} tint={color.textSecondary} style={{ transform: [{ rotate: '90deg' }] }} />
      </Pressable>
      {editing && !!id && data?.entries.some(row => row.movement.id === id && row.movement.type === 'expense') && (
        <Pressable accessibilityRole="link" accessibilityLabel={t('Quote da rimborsare')} style={styles.chip}
          onPress={() => router.push({ pathname: '/reimbursements', params: { expense: id } })}>
          <Icon name="people" size={15} tint={color.textSecondary} />
          <Text style={styles.chipText} numberOfLines={1}>{t('Quote da rimborsare')}</Text>
        </Pressable>
      )}
    </View>
  );

  const footer = pendingDelete && version && id ? (
    <View style={styles.confirmRow}>
      <Button label={t('Annulla')} variant="secondary" style={{ flex: 1 }} onPress={() => setPendingDelete(false)} />
      <Button label={t('Conferma eliminazione')} icon="trash" variant="danger" style={{ flex: 2 }} disabled={busy} onPress={() => void run(async store => {
        await store.deleteMovement(id, version.revision, version.generation);
        close();
      }, t('Impossibile eliminare il movimento. Potrebbe essere stato modificato o collegato.'))} />
    </View>
  ) : (
    <View style={{ gap: 6 }}>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>}
      <Button label={editing ? t('Salva modifiche') : t(saveLabels[type])} icon="check" disabled={busy || !canSave} onPress={save} />
    </View>
  );

  const main = data && (
    <>
      {header}
      <Segmented value={type} onChange={selectType}
        options={(Object.keys(movementTypes) as Kind[]).map(value => ({ value, label: t(movementTypes[value]) }))} />
      {tiles}
      {amountBlock}
      {received}
      {noteField}
      {chips}
      {!keyboardOpen && <Keypad onKey={press} onClear={clearAmount} separator={decimalSeparator} backLabel={t('Cancella')}
        separatorLabel={t('Virgola')} keyHeight={height < 720 ? 42 : 48} />}
      {footer}
      {desktop && (
        <Text style={styles.hint}>{t('Scrivi l’importo con la tastiera · Invio salva · Esc chiude')}</Text>
      )}
    </>
  );

  const subPage = (name: string, content: ReactNode) => (
    <>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Indietro')} hitSlop={8} onPress={() => setPanel('main')} style={styles.back}>
          <Icon name="back" size={18} tint={color.text} />
        </Pressable>
        <Text accessibilityRole="header" style={[typography.heading, { flex: 1 }]}>{name}</Text>
      </View>
      {content}
    </>
  );

  const accountList = (
    <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
      {available.filter(item => item.id !== (panel === 'destination' ? accountId : type === 'transfer' ? destinationId : null)).map(item => {
        const look = accountAppearance(item);
        const selected = item.id === (panel === 'destination' ? destinationId : accountId);
        return (
          <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${item.name} · ${item.currency}`} accessibilityState={{ selected }}
            onPress={() => chooseAccount(item)} style={[styles.accountRow, selected && { borderColor: color.textSecondary }]}>
            <IconBadge icon={look.icon} tint={look.color} size={36} />
            <Text style={[typography.bodyStrong, { flex: 1 }]} numberOfLines={1}>{item.name}</Text>
            <Text style={typography.caption}>{item.currency}</Text>
          </Pressable>
        );
      })}
      <Button label={t('Nuovo conto')} icon="plus" variant="secondary" compact href="/accounts?create=1" />
    </ScrollView>
  );

  const categoryGrid = (
    <View style={{ gap: 12 }}>
      <View style={styles.grid}>
        {categories.map(item => {
          const look = categoryLook(item);
          const selected = item.name === category && !newCategory;
          return (
            <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.name} accessibilityState={{ selected }} aria-selected={selected}
              onPress={() => { setNewCategory(false); setCategory(item.name); setPanel('main'); }}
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
        <View style={styles.confirmRow}>
          <View style={[styles.noteField, { flex: 1 }]}>
            <TextInput placeholder={t('Nome della nuova categoria')} placeholderTextColor={color.textMuted} value={category} autoFocus
              accessibilityLabel={t('Nome della nuova categoria')} onChangeText={setCategory} editable={!busy}
              onSubmitEditing={() => category.trim() && setPanel('main')} style={styles.noteInput} />
          </View>
          <Button label={t('Fine')} variant="light" disabled={!category.trim()} onPress={() => setPanel('main')} />
        </View>
      )}
    </View>
  );

  const calendar = (
    <View style={{ gap: 12 }}>
      <CalendarGrid value={date} onChange={setDate} />
      <Button label={dayLabel(date, language)} variant="light" onPress={() => setPanel('main')} />
    </View>
  );

  const body = !data ? (
    <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[typography.heading, { flex: 1 }]}>{title}</Text>
        <IconButton icon="close" label={t('Chiudi')} onPress={close} />
      </View>
      <Text style={typography.caption}>
        {archive === null ? t('L’inserimento è disponibile nell’app mobile.') : error ? t(error) : t('Apertura archivio…')}
      </Text>
    </>
  ) : panel === 'account' ? subPage(type === 'transfer' ? t('Da') : t('Dal conto'), accountList)
    : panel === 'destination' ? subPage(t('A'), accountList)
    : panel === 'category' ? subPage(t('Categoria'), categoryGrid)
    : panel === 'date' ? subPage(t('Data'), calendar)
    : main;

  const web = Platform.OS === 'web';
  return (
    <View style={[styles.screen, web && styles.scrim, web && (desktop ? styles.scrimCentered : styles.scrimBottom)]}>
      <StatusBar style="light" />
      {web && <Pressable focusable={false} accessible={false} onPress={close} style={StyleSheet.absoluteFill} />}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[web ? undefined : { flex: 1 }, web && desktop && styles.cardDesktopWrap]}>
        <SafeAreaView edges={desktop ? [] : ['bottom', ...(web ? [] : ['left', 'right'] as const)]}
          style={[styles.card, web && !desktop && styles.cardSheet, web && desktop && styles.cardDialog, !web && { flex: 1 }]}>
          {body}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}

function PickTile({ label, value, accessibilityLabel, icon, tint, onPress }: {
  label: string;
  value: string;
  accessibilityLabel: string;
  icon: IconName;
  tint: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
      style={({ pressed }) => [styles.pickTile, { backgroundColor: withAlpha(tint, pressed ? 0.3 : 0.2), borderColor: withAlpha(tint, 0.3) }]}>
      <IconBadge icon={icon} tint={tint} size={34} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={typography.caption} numberOfLines={1}>{label}</Text>
        <Text style={typography.bodyStrong} numberOfLines={1}>{value}</Text>
      </View>
      <Icon name="forward" size={12} tint={color.text} style={{ transform: [{ rotate: '90deg' }] }} />
    </Pressable>
  );
}

/** The desktop amount field grows with the number so the currency symbol stays next to it (tabular digits). */
function amountFieldWidth(text: string, fontSize: number) {
  return Math.min(380, Math.max(2, text.length) * fontSize * 0.57 + 6);
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.sheet },
  scrim: { backgroundColor: 'rgba(0,0,0,0.62)' },
  scrimBottom: { justifyContent: 'flex-end' },
  scrimCentered: { alignItems: 'center', justifyContent: 'center' },
  cardDesktopWrap: { width: 440, maxWidth: '94%' },
  card: { backgroundColor: color.sheet, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, gap: 10 },
  cardSheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderTopWidth: 1, borderColor: color.border },
  cardDialog: { borderRadius: radius.dialog, borderWidth: 1, borderColor: color.border, padding: 18 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  headerLink: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary, paddingHorizontal: 6 },
  back: { width: 40, height: 40, borderRadius: radius.round, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: 10 },
  pickTile: { flex: 1, minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: radius.inset, borderWidth: 1 },
  amountBlock: { alignItems: 'center', paddingTop: 2 },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, justifyContent: 'center', maxWidth: '100%', minHeight: 66 },
  amountText: { fontFamily: font.semibold, fontSize: 54, color: color.text, letterSpacing: -2, fontVariant: ['tabular-nums'] },
  amountInput: { textAlign: 'right', padding: 0, borderWidth: 0, outlineStyle: 'none' } as object,
  currency: { color: color.textSecondary, fontSize: 34 },
  preview: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary, minHeight: 16 },
  noteField: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: radius.inset,
    borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset },
  noteInput: { flex: 1, minHeight: 44, fontFamily: font.regular, fontSize: 15, color: color.text, outlineStyle: 'none' } as object,
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, borderRadius: radius.chip,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border, flexShrink: 1 },
  chipText: { fontFamily: font.medium, fontSize: 13, color: color.text, flexShrink: 1 },
  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  accountRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: radius.row,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: 'transparent' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 4, borderRadius: radius.inset, borderWidth: 1,
    borderColor: 'transparent', width: '23%' },
  tileText: { fontFamily: font.medium, fontSize: 11, color: color.textSecondary, textAlign: 'center' },
  hint: { fontFamily: font.regular, fontSize: 12, color: color.textMuted, textAlign: 'center' },
  error: { fontFamily: font.regular, fontSize: 13, color: color.negative },
});
