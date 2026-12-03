import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { currencyDecimals, moneyFromMinorUnits, parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import type { Preferences, ReimbursementShareChoice } from '@/domain/ledger/preferences';
import { categoryLook } from '@/features/categories/appearance';
import { nextPersonColor, personColor } from '@/features/preferences/person-appearance';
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
import { defaultRefundEntry, refundSummary, resolveRefundShares } from '@/features/quick-add/refund-split';
import type { RefundEntry, RefundMode } from '@/features/quick-add/refund-split';
import { Button, IconBadge, IconButton, PersonAvatar, Segmented, useLayout } from '@/ui/components';
import { CalendarGrid } from '@/ui/date-picker';
import { currencySymbol, dayLabel, normalizeAmountInput, shiftDay, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { color, font, radius, scheme, type as typography, withAlpha } from '@/ui/theme';
import { showToast } from '@/ui/toast';

const movementTypes = { expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento' } as const;
type Kind = keyof typeof movementTypes;
type Panel = 'main' | 'account' | 'destination' | 'category' | 'date' | 'refund';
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
  const [refund, setRefund] = useState<RefundEntry[]>([]);
  const [newPerson, setNewPerson] = useState<string>();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState(false);
  const operation = useRef(false);
  const newMovementId = useRef<string | undefined>(undefined);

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
          const kind = tile?.type ?? (startKind === 'income' ? 'income' : 'expense');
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
    if (next !== 'expense') setRefund([]);
    setCategory(next === 'transfer' ? '' : suggestedCategory(data, preferences, next, accountId));
  }

  const available = data?.accounts.filter(item => !item.archived || item.id === accountId || item.id === destinationId) ?? [];
  const source = available.find(item => item.id === accountId);
  const destination = available.find(item => item.id === destinationId);
  const categories = type === 'transfer' ? [] : rankedCategories(data, type);
  const currency: CurrencyCode = source?.currency ?? 'EUR';
  const decimals = currencyDecimals[currency];

  const press = useCallback((key: string) => {
    setAmount(current => pressCalculatorKey(current, key, decimalSeparator, decimals));
  }, [decimalSeparator, decimals]);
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
  const people = data?.reimbursements.people ?? [];
  const refundAllowed = !editing && type === 'expense';
  const refundOn = refundAllowed && refund.length > 0;
  const shares = refundOn ? resolveRefundShares(total ?? 0, refund, language, currency) : [];
  const refundTotal = refundSummary(total ?? 0, shares);
  const loanOpening = data?.personalLoans.some(loan => loan.account_id === id);
  const invalidRefund = refundOn && shares.some(share => share <= 0);
  const canSave = Boolean(!invalidRefund && source && total !== undefined && total > 0 && (!editing || version) && (type !== 'transfer' || (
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
      let refundFailed = false;
      if (!editing && type === 'expense') {
        try {
          for (const [index, share] of shares.entries()) {
            if (share > 0) await store.saveReimbursementShare(movement.id, refund[index].personId, moneyFromMinorUnits(share, source.currency));
          }
        } catch {
          refundFailed = true;
        }
      }
      if (refundFailed) showToast(t('Spesa salvata, ma il rimborso no. Aggiungilo dal movimento.'));
      else if (!editing) await announceSaved(store, movement.id);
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
      const { note, tag } = splitNoteAndTags(noteText);
      const draftId = await store.captureDraft({
        externalId: newMovementId.current, source: 'manual',
        details: {
          date: date.trim() ? parseAccountingDate(date.trim()) : null,
          amount: total !== undefined && total > 0 ? parseMoney(minorUnitsToDecimal(total, source.currency), source.currency) : null,
          accountId: source.id, merchant: '', category, note, ...(tag ? { tag } : {}),
        },
      });
      router.dismissTo({ pathname: '/drafts', params: { id: draftId } });
    }, t('Impossibile salvare la bozza. Controlla conto, importo e data.'));
  }

  // Desktop: Enter saves and Esc closes (or leaves the open sub-page).
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (panel === 'main') close(); else setPanel('main');
    } else if (event.key === 'Enter' && panel === 'main') {
      const target = event.target as HTMLElement | null;
      if (target?.closest('button, [role="button"], [role="tab"], a')) return;
      event.preventDefault();
      save();
    }
  });
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (event: KeyboardEvent) => handleShortcut(event);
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

  function toggleRefund() {
    if (refundOn) { setRefund([]); return; }
    const saved = people.find(person => person.id === preferences.reimbursement_person);
    if (saved) setRefund([defaultRefundEntry(saved.id, preferences.reimbursement_share as ReimbursementShareChoice | undefined)]);
    else setPanel('refund');
  }

  const personById = (personId: string) => people.find(person => person.id === personId);
  const refundNames = refund.map(entry => personById(entry.personId)?.name ?? '').filter(Boolean);
  const refundHeadline = refundNames.length === 0 ? '' : refund.length === 1
    ? refund[0].mode === 'all' && shares[0] === total ? t('{0} ti restituisce tutto', refundNames[0])
      : refund[0].mode === 'half' ? t('{0} ti restituisce metà', refundNames[0]) : t('{0} ti restituisce {1}', refundNames[0], amountInput({ currency, minorUnits: shares[0] }))
    : t('{0} ti restituiscono {1}', refundNames.join(', '), amountInput({ currency, minorUnits: refundTotal.returned }));
  const refundRow = refundOn && (
    <View style={styles.refundRow}>
      <PersonAvatar name={refundNames[0] ?? '?'} tint={people[0] ? personColor(personById(refund[0].personId) ?? people[0]) : undefined} size={30} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={typography.bodyStrong} numberOfLines={1}>{refundHeadline}</Text>
        <Text style={typography.caption} numberOfLines={1}>
          {amountInput({ currency, minorUnits: refundTotal.returned })} {symbol} · {t('di tasca tua')} {amountInput({ currency, minorUnits: refundTotal.own })} {symbol}
        </Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Cambia')} onPress={() => setPanel('refund')} style={styles.refundChange}>
        <Icon name="filter" size={14} tint={color.text} />
        <Text style={styles.chipText}>{t('Cambia')}</Text>
      </Pressable>
    </View>
  );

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
      <PickTile label={type === 'transfer' ? t('Da') : t('Dal conto')} value={source?.name ?? t('Scegli')}
        accessibilityLabel={`${t('Conto')}: ${source?.name ?? t('Scegli conto')}`}
        icon={sourceLook?.icon ?? 'bank'} tint={sourceLook?.color ?? color.textSecondary} onPress={() => setPanel('account')} />
      {type === 'transfer' ? (
        <PickTile label={t('A')} value={destination?.name ?? t('Scegli')}
          accessibilityLabel={`${t('A')}: ${destination?.name ?? t('Scegli destinazione')}`}
          icon={destinationLook?.icon ?? 'bank'} tint={destinationLook?.color ?? color.textSecondary} onPress={() => setPanel('destination')} />
      ) : (
        <PickTile label={t('Categoria')} value={category || t('Scegli')}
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
      {refundAllowed && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Qualcuno ti rimborsa?')} accessibilityState={{ selected: refundOn }}
          onPress={toggleRefund}
          style={[styles.chip, refundOn && { backgroundColor: color.positive, borderColor: color.positive }]}>
          <Icon name="people" size={15} tint={refundOn ? color.onSelected : color.textSecondary} />
          <Text style={[styles.chipText, refundOn && { color: color.onSelected }]} numberOfLines={1}>{t('Rimborso')}</Text>
        </Pressable>
      )}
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
      {invalidRefund && <Text accessibilityRole="alert" style={styles.error}>{t('Inserisci una quota positiva per ogni persona o rimuovila dal rimborso.')}</Text>}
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
      {refundRow}
      {!keyboardOpen && <Keypad onKey={press} onClear={clearAmount} separator={decimalSeparator} backLabel={t('Cancella')}
        separatorLabel={t('Virgola')} keyHeight={(height < 720 ? 42 : 48) - (refundOn ? 6 : 0)} />}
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
              <IconBadge icon={look.icon} tint={selected ? color.onSelected : look.color} size={48} background={selected ? look.color : undefined} />
              <Text numberOfLines={1} style={[styles.tileText, selected && { color: color.text }]}>{item.name}</Text>
            </Pressable>
          );
        })}
        <Pressable accessibilityRole="button" accessibilityLabel={t('Nuova categoria')} onPress={() => { setNewCategory(true); setCategory(''); }}
          style={[styles.tile, newCategory && { borderColor: color.textSecondary }]}>
          <IconBadge icon="plus" tint={color.textSecondary} size={48} background={color.surfaceRaised} />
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

  function toggleRefundPerson(personId: string) {
    setRefund(current => current.some(entry => entry.personId === personId)
      ? current.filter(entry => entry.personId !== personId)
      : [...current, current.length === 0 ? defaultRefundEntry(personId, preferences.reimbursement_share as ReimbursementShareChoice | undefined) : { personId, mode: 'amount', amount: '' }]);
  }
  function updateRefund(personId: string, change: Partial<RefundEntry>) {
    setRefund(current => current.map(entry => entry.personId === personId ? { ...entry, ...change } : entry));
  }
  function addPerson() {
    const name = newPerson?.trim();
    if (!name || !archive) return;
    void run(async store => {
      const existing = people.find(person => person.name.toLocaleLowerCase() === name.toLocaleLowerCase());
      const personId = existing?.id ?? randomUUID();
      if (!existing) await store.savePerson({ id: personId, name, color: nextPersonColor(people) });
      setData(await store.snapshot());
      setNewPerson(undefined);
      setRefund(current => current.some(entry => entry.personId === personId) ? current : [...current,
        current.length === 0 ? defaultRefundEntry(personId, preferences.reimbursement_share as ReimbursementShareChoice | undefined) : { personId, mode: 'amount', amount: '' }]);
    }, t('Impossibile aggiungere la persona.'));
  }
  const refundModes: { value: RefundMode; label: string }[] = [
    { value: 'all', label: t('Tutto') }, { value: 'half', label: t('Metà') }, { value: 'amount', label: t('Importo') },
  ];
  const refundPanel = (
    <View style={{ gap: 12 }}>
      <View style={styles.refundBox}>
        {people.map(person => {
          const index = refund.findIndex(entry => entry.personId === person.id);
          const entry = refund[index];
          return (
            <View key={person.id} style={{ gap: 8 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={person.name} accessibilityState={{ selected: !!entry }}
                onPress={() => toggleRefundPerson(person.id)} style={styles.personRow}>
                <PersonAvatar name={person.name} tint={personColor(person)} size={34} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={typography.bodyStrong} numberOfLines={1}>{person.name}</Text>
                  {person.id === preferences.reimbursement_person && <Text style={typography.caption}>{t('predefinita')}</Text>}
                </View>
                <Text style={typography.bodyStrong}>{entry ? `${amountInput({ currency, minorUnits: shares[index] })} ${symbol}` : '—'}</Text>
              </Pressable>
              {entry && (
                <View style={{ gap: 8 }}>
                  <Segmented value={entry.mode} onChange={mode => updateRefund(person.id, { mode })} options={refundModes} />
                  {entry.mode === 'amount' && (
                    <View style={styles.noteField}>
                      <TextInput value={entry.amount} onChangeText={text => updateRefund(person.id, { amount: text })} inputMode="decimal" autoFocus={!desktop}
                        placeholder={placeholder} placeholderTextColor={color.textMuted} accessibilityLabel={t('Importo che ti restituisce {0}', person.name)}
                        style={styles.noteInput} />
                      <Text style={typography.caption}>{symbol}</Text>
                    </View>
                  )}
                </View>
              )}
            </View>
          );
        })}
        {newPerson === undefined ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('Aggiungi persona')} onPress={() => setNewPerson('')} style={styles.personRow}>
            <IconBadge icon="plus" tint={color.textSecondary} size={34} background={color.surfaceRaised} />
            <Text style={[typography.body, { color: color.textSecondary }]}>{t('Aggiungi persona')}</Text>
          </Pressable>
        ) : (
          <View style={styles.confirmRow}>
            <View style={[styles.noteField, { flex: 1 }]}>
              <TextInput value={newPerson} onChangeText={setNewPerson} autoFocus placeholder={t('Nome della persona')} placeholderTextColor={color.textMuted}
                accessibilityLabel={t('Nome della persona')} onSubmitEditing={addPerson} editable={!busy} style={styles.noteInput} />
            </View>
            <Button label={t('Aggiungi')} variant="light" disabled={!newPerson.trim() || busy} onPress={addPerson} />
          </View>
        )}
      </View>
      <View style={styles.summaryBox}>
        <View style={styles.summaryLine}><Text style={typography.body}>{t('Hai pagato')}</Text>
          <Text style={typography.bodyStrong}>{amountInput({ currency, minorUnits: refundTotal.paid })} {symbol}</Text></View>
        <View style={styles.summaryLine}><Text style={typography.body}>{t('Ti restituiscono')}</Text>
          <Text style={[typography.bodyStrong, { color: color.positive }]}>−{amountInput({ currency, minorUnits: refundTotal.returned })} {symbol}</Text></View>
        <View style={[styles.summaryLine, styles.summaryTotal]}><Text style={typography.bodyStrong}>{t('Di tasca tua')}</Text>
          <Text style={typography.bodyStrong}>{amountInput({ currency, minorUnits: refundTotal.own })} {symbol}</Text></View>
      </View>
      {invalidRefund && <Text accessibilityRole="alert" style={styles.error}>{t('Inserisci una quota positiva per ogni persona o rimuovila dal rimborso.')}</Text>}
      <Button label={t('Fatto')} icon="check" variant="light" onPress={() => setPanel('main')} />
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
    : panel === 'refund' ? subPage(t('Chi ti rimborsa?'), refundPanel)
    : main;

  const web = Platform.OS === 'web';
  return (
    <View style={[styles.screen, web && styles.scrim, web && (desktop ? styles.scrimCentered : styles.scrimBottom)]}>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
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
        <Text style={typography.bodyStrong} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{value}</Text>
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
  scrim: { backgroundColor: color.veil },
  scrimBottom: { justifyContent: 'flex-end' },
  scrimCentered: { alignItems: 'center', justifyContent: 'center' },
  cardDesktopWrap: { width: 440, maxWidth: '94%' },
  card: { backgroundColor: color.sheet, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, gap: 10 },
  cardSheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderTopWidth: 1, borderColor: color.border },
  cardDialog: { borderRadius: radius.dialog, borderWidth: 1, borderColor: color.border, padding: 18 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  headerLink: { fontFamily: font.medium, fontSize: 14, color: color.textSecondary, paddingHorizontal: 8, paddingVertical: 10 },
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
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, borderRadius: radius.chip,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border, flexShrink: 1 },
  chipText: { fontFamily: font.medium, fontSize: 13, color: color.text, flexShrink: 1 },
  refundRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.inset,
    borderWidth: 1, borderColor: withAlpha(color.positive, 0.4), backgroundColor: withAlpha(color.positive, 0.12) },
  refundChange: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: radius.chip, backgroundColor: color.surfaceRaised },
  refundBox: { gap: 10, padding: 12, borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset },
  personRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  summaryBox: { gap: 6, padding: 14, borderRadius: radius.inset, backgroundColor: color.surfaceInset },
  summaryLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryTotal: { borderTopWidth: 1, borderTopColor: color.border, paddingTop: 8, marginTop: 2 },
  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  accountRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: radius.row,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: 'transparent' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  tile: { alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 4, borderRadius: radius.inset, borderWidth: 1,
    borderColor: 'transparent', width: '23%' },
  tileText: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, color: color.textSecondary, textAlign: 'center', alignSelf: 'stretch' },
  hint: { fontFamily: font.regular, fontSize: 12, color: color.textMuted, textAlign: 'center' },
  error: { fontFamily: font.regular, fontSize: 13, color: color.negative },
});
