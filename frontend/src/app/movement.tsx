import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { MerchantRule } from '@/domain/ledger/merchant-rule';
import { merchantKey } from '@/domain/ledger/merchant-rule';
import { matchesExpense } from '@/domain/ledger/payment-draft';
import type { DraftDetails } from '@/domain/ledger/payment-draft';
import type { ParsedReceipt } from '@/features/receipts/parser';
import { availablePhoto, releasePhoto, retainPhoto } from '@/features/receipts/photo';
import type { ReceiptPhoto } from '@/features/receipts/photo';
import { ReceiptCheck, ReceiptImage } from '@/features/receipts/review';
import { parseAccountingDate } from '@/domain/ledger/accounting-date';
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
import { joinNoteAndTags, noteAndTagsToSave, splitNoteAndTags } from '@/features/quick-add/note-tags';
import { partEntries, resolveCategorySplit } from '@/features/quick-add/category-split';
import { takeAutosaveToken } from '@/features/intents/autosave';
import { resolveIntentMovement } from '@/features/intents/catalog';
import { parsePhrase } from '@/features/quick-add/phrase';
import type { PhrasePart, PhraseResult } from '@/features/quick-add/phrase';
import type { PartEntry } from '@/features/quick-add/category-split';
import { defaultRefundEntry, refundSummary, resolveRefundShares } from '@/features/quick-add/refund-split';
import type { RefundEntry, RefundMode } from '@/features/quick-add/refund-split';
import { accountOptions, categoryOptions } from '@/features/pickers/options';
import { Button, Chip, ConfirmDialog, ErrorState, Field, IconBadge, IconButton, IconStack, Kbd, PersonAvatar, Segmented, Skeleton, useLayout } from '@/ui/components';
import { CalendarGrid } from '@/ui/date-picker';
import { currencySymbol, dayLabel, normalizeAmountInput, shiftDay, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { Picker } from '@/ui/picker';
import { hasOpenLayer } from '@/ui/overlay';
import { color, font, radius, scheme, space, type as typography, withAlpha } from '@/ui/theme';
import { showToast } from '@/ui/toast';
import { readOnlySpaceIds } from '@/domain/ledger/spaces';

const movementTypes = { expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento' } as const;
type Kind = keyof typeof movementTypes;
type Panel = 'main' | 'newCategory' | 'date' | 'refund' | 'parts';
type Picking = 'account' | 'destination' | 'category' | 'part';
type PhraseField = 'type' | 'amount' | 'account' | 'category' | 'date' | 'note' | 'refund';
type ArchiveSnapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

const titles = { expense: 'Nuova spesa', income: 'Nuova entrata', transfer: 'Nuovo trasferimento' } as const;
const saveLabels = { expense: 'Salva spesa', income: 'Salva entrata', transfer: 'Salva trasferimento' } as const;
const savedMessages = { expense: 'Spesa salvata', income: 'Entrata salvata', transfer: 'Trasferimento salvato' } as const;
const deleteTitles = { expense: 'Eliminare questa spesa?', income: 'Eliminare questa entrata?', transfer: 'Eliminare questo trasferimento?' } as const;
const openFailed = 'Impossibile aprire l’archivio locale.';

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

/** The last different notes written for a category, newest first: tapping one fills the note. */
function recentNotes(snapshot: ArchiveSnapshot | undefined, categoryId: string | undefined) {
  if (!snapshot || !categoryId) return [];
  const notes: string[] = [];
  const rows = snapshot.entries.filter(({ movement }) => (movement.type === 'expense' || movement.type === 'income') && movement.categoryId === categoryId)
    .sort((a, b) => b.movement.date.localeCompare(a.movement.date));
  for (const { movement } of rows) {
    const note = movement.note?.trim();
    if (note && !notes.some(item => item.toLocaleLowerCase() === note.toLocaleLowerCase())) notes.push(note);
    if (notes.length === 3) break;
  }
  return notes;
}

/** "sab 28 nov": the short weekday and date shown on the date chip. */
function chipDate(date: string, language: 'it' | 'en') {
  return `${dayLabel(date, language).split(/[ ,]+/)[0].slice(0, 3).toLowerCase()} ${shortDate(date, language)}`;
}

function receiptSuggestions(snapshot: ArchiveSnapshot, rules: MerchantRule[], merchant: string, currency?: CurrencyCode) {
  const key = merchantKey(merchant);
  if (!key) return {};
  const rule = rules.find(item => item.merchant_key === key);
  const category = snapshot.categories.find(item => item.id === rule?.category_id && !item.archived)?.name;
  const accountIds = new Set(snapshot.accounts.filter(item => !item.archived && (!currency || item.currency === currency)).map(item => item.id));
  const recent = snapshot.entries.map(entry => entry.movement)
    .filter(movement => movement.type === 'expense' && accountIds.has(movement.accountId) && merchantKey(movement.merchant ?? movement.note ?? '') === key)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return { category, accountId: recent?.type === 'expense' ? recent.accountId : undefined };
}

type ReceiptReview = { photo: ReceiptPhoto; parsed?: ParsedReceipt; readingFailed?: boolean };
type ReceiptField = 'total' | 'merchant' | 'date' | 'account' | 'category';

export default function MovementRoute() {
  return <MovementScreen />;
}

export function MovementScreen({ receipt }: { receipt?: ReceiptReview }) {
  const { t, amountInput, decimalSeparator, language } = useLedgerPresentation();
  const router = useRouter();
  const { desktop, ready } = useLayout();
  const { height } = useWindowDimensions();
  const { id, duplicate, account, origin, categoryId, kind: startKind, from, to, amount: linkedAmount, note: linkedNote, autosave, phrase: linkedPhrase } = useLocalSearchParams<{
    id?: string; duplicate?: string; account?: string; origin?: string; categoryId?: string; kind?: string; from?: string; to?: string;
    /** P3-03 · from Siri/Shortcuts: the amount as a plain number ("18.4"), a note, and "1" to save at once. */
    amount?: string; note?: string; autosave?: string;
    /** Text shared to Quadra from another Android app: read like a typed sentence. */
    phrase?: string;
  }>();
  /** Saved once, as soon as the card is filled, when Siri gave amount, category and account (token from the bridge). */
  const [autoSaveAllowed] = useState(() => takeAutosaveToken(autosave));
  const autoSave = useRef(autoSaveAllowed);
  const duplicateMode = duplicate === '1';
  const editing = Boolean(id && !duplicateMode);
  const [archive, setArchive] = useState<LedgerArchive | null>();
  const [data, setData] = useState<ArchiveSnapshot>();
  const [version, setVersion] = useState<{ revision: number; generation: number }>();
  const [preferences, setPreferences] = useState<Preferences>({});
  const [type, setType] = useState<Kind>('expense');
  const [panel, setPanel] = useState<Panel>('main');
  const [picking, setPicking] = useState<Picking>();
  const [mainHeight, setMainHeight] = useState(0);
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [attach, setAttach] = useState(false);
  const [savedPhoto, setSavedPhoto] = useState<string>();
  const [verified, setVerified] = useState<Partial<Record<ReceiptField, boolean>>>({});
  const [merchantRules, setMerchantRules] = useState<MerchantRule[]>([]);
  const [linked, setLinked] = useState<Set<string>>();
  const parsed = receipt?.parsed;

  function verify(field: ReceiptField) {
    if (receipt) setVerified(previous => previous[field] ? previous : { ...previous, [field]: true });
  }
  const warn = (field: ReceiptField) => Boolean((parsed || receipt?.readingFailed) && !verified[field]);
  const [destinationAmount, setDestinationAmount] = useState('');
  const [category, setCategory] = useState('');
  const [noteText, setNoteText] = useState('');
  const [loadedNote, setLoadedNote] = useState<{ note: string; tag: string }>();
  const [refund, setRefund] = useState<RefundEntry[]>([]);
  /** "Dividi per categoria" (P7-02): two or more parts, or none. */
  const [parts, setParts] = useState<PartEntry[]>([]);
  /** P7-06: the sentence typed (or dictated) and what it filled; `phraseBase` is the card before the sentence. */
  const [phrase, setPhrase] = useState('');
  const [parsedPhrase, setParsedPhrase] = useState<PhraseResult>();
  const phraseBase = useRef<{ type: Kind; amount: string; accountId: string; category: string; date: string; noteText: string; refund: RefundEntry[] }>(undefined);
  /** Fields the person changed by hand while a sentence is written: the sentence no longer overwrites them. */
  const phraseTouched = useRef(new Set<PhraseField>());
  const [partIndex, setPartIndex] = useState(0);
  const [newPerson, setNewPerson] = useState<string>();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [amountFocused, setAmountFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState(false);
  /** Bumped by "Riprova" when the archive could not be opened. */
  const [attempt, setAttempt] = useState(0);
  const operation = useRef(false);
  const newMovementId = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const store = await getLocalArchive();
        const [snapshot, saved = {}, rules = [], reviewed, attached] = await Promise.all([
          store?.snapshot(), store?.loadPreferences(), (receipt || !id) && store ? store.listMerchantRules() : undefined,
          receipt && store ? store.listDrafts() : undefined, id && !duplicateMode ? store?.receiptPhoto('movement', id) : undefined,
        ]);
        if (!active) return;
        setArchive(store);
        setSavedPhoto(attached && availablePhoto(attached) || undefined);
        if (reviewed) setLinked(new Set(reviewed.flatMap(draft => draft.movementId ? [draft.movementId] : [])));
        if (!snapshot) return;
        setPreferences(saved);
        if (receipt || !id) setMerchantRules(rules);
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
          setLoadedNote({ note: movement.note ?? '', tag: entry.tag });
          if (movement.type === 'transfer') {
            setType(movement.type);
            setAccountId(movement.fromAccountId);
            setDestinationId(movement.toAccountId);
            setAmount(amountInput(movement.fromAmount));
            setDestinationAmount(amountInput(movement.toAmount));
          } else if (movement.type === 'expense' || movement.type === 'income') {
            setType(movement.type);
            setMerchant(movement.merchant ?? '');
            setAccountId(movement.accountId);
            setAmount(amountInput(movement.amount));
            setCategory(snapshot.categories.find(item => item.id === movement.categoryId && (!duplicateMode || !item.archived))?.name ?? '');
            // A duplicate keeps the parts whose category is still active: the last one takes the rest, so the amount of
            // an archived category goes there. With one active part left the copy has that single category.
            const kept = (movement.categoryParts ?? []).filter(part => !duplicateMode || snapshot.categories.some(item => item.id === part.categoryId && !item.archived));
            if (kept.length > 1) {
              setParts(partEntries(kept, minorUnits => amountInput({ currency: movement.amount.currency, minorUnits })));
            } else if (kept.length === 1) {
              setCategory(snapshot.categories.find(item => item.id === kept[0]!.categoryId)?.name ?? '');
            }
          }
        } else {
          // Account: the one the person came from, then the default from the settings, then the last used.
          const active = (accountId: string | undefined) => snapshot.accounts.find(item => item.id === accountId && !item.archived)?.id;
          // The account of the newest expense (AGG-01: not the first row of the archive).
          const recent = snapshot.entries.filter(({ movement }) =>
            movement.type === 'expense' && snapshot.accounts.some(item => item.id === movement.accountId && !item.archived),
          ).reduce<ArchiveSnapshot['entries'][number] | undefined>((newest, row) => !newest || row.movement.date > newest.movement.date ? row : newest, undefined)?.movement;
          const suggestedAccount = active(account) ?? active(saved.default_account)
            ?? (recent?.type === 'expense' ? recent.accountId : snapshot.accounts.find(item => !item.archived)?.id ?? '');
          if (receipt) {
            const name = parsed?.merchant.value ?? '';
            const choices = receiptSuggestions(snapshot, rules, name, parsed?.total.value ? 'EUR' : undefined);
            const euroAccount = snapshot.accounts.find(item => !item.archived && item.currency === 'EUR');
            const receiptAccount = choices.accountId
              ?? (parsed?.total.value && snapshot.accounts.find(item => item.id === suggestedAccount)?.currency !== 'EUR' ? euroAccount?.id ?? '' : suggestedAccount);
            setMerchant(name);
            setAccountId(parsed?.checkCurrency ? '' : receiptAccount);
            setCategory(choices.category ?? '');
            setDate(parsed?.date.value ?? today());
            if (parsed?.total.value) setAmount(amountInput({ currency: 'EUR', minorUnits: parsed.total.value }));
            setVerified({
              account: !parsed?.checkCurrency && Boolean(choices.accountId), category: Boolean(choices.category), merchant: parsed?.merchant.confidence === 'high',
              date: parsed?.date.confidence === 'high', total: parsed?.total.confidence === 'high',
            });
            return;
          }
          if (startKind === 'transfer') {
            // Opened from an account's Ricarica / Preleva / Trasferisci: the two accounts come with the link.
            setType('transfer');
            setAccountId(active(from) ?? suggestedAccount);
            setDestinationId(active(to) ?? '');
            return;
          }
          setAccountId(suggestedAccount);
          const intent = resolveIntentMovement({
            startKind,
            categoryId,
            accountId: account,
            amount: linkedAmount,
            categories: snapshot.categories,
            accounts: snapshot.accounts,
            readOnlySpaceIds: readOnlySpaceIds(snapshot.spaceIdentities, snapshot.spaceMembers),
          });
          setType(intent.kind);
          setCategory(intent.category?.name ?? suggestedCategory(snapshot, saved, intent.kind, suggestedAccount));
          // From Siri: the amount in the account's currency, and the note.
          const siriAccount = snapshot.accounts.find(item => item.id === suggestedAccount);
          const siriAmount = Number(linkedAmount);
          if (linkedAmount && siriAccount && Number.isFinite(siriAmount) && siriAmount > 0) {
            try {
              // Rounded to the currency's decimals: 18.4 yen is 18 yen, 12.345 € is 12,35 €.
              setAmount(amountInput(parseMoney(siriAmount.toFixed(currencyDecimals[siriAccount.currency]), siriAccount.currency)));
            } catch {
              autoSave.current = false;
            }
          } else autoSave.current = false;
          if (linkedNote) setNoteText(linkedNote);
          // Only autosave when category type, intent kind, valid writable account and amount all match.
          if (!intent.allowAutosave || account !== suggestedAccount) autoSave.current = false;
        }
      } catch {
        if (active) setError(openFailed);
      }
    })();
    return () => { active = false; };
    // amountInput follows the language: changing it must not reload the form and drop what the person typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, categoryId, duplicateMode, id, startKind, from, to, attempt, receipt?.photo, parsed, linkedAmount, linkedNote]);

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
    touch('type');
    touch('category');
    setType(next);
    
    if (next !== 'expense') setRefund([]);
    setParts([]);
    setCategory(next === 'transfer' ? '' : suggestedCategory(data, preferences, next, accountId));
  }

  // P8-01: accounts of a space where this device can only view are not offered (an open movement keeps its own).
  const readOnly = data ? readOnlySpaceIds(data.spaceIdentities, data.spaceMembers) : new Set<string>();
  const available = data?.accounts.filter(item => ((!item.archived && !(item.spaceId && readOnly.has(item.spaceId)))
    || item.id === accountId || item.id === destinationId)) ?? [];
  const source = available.find(item => item.id === accountId);
  const destination = available.find(item => item.id === destinationId);
  // Same order as the Home grid, so the picker and the grid match (AGG-07).
  const categories = type === 'transfer' ? [] : (data?.categories ?? []).filter(item => item.type === type && !item.archived);
  const currency: CurrencyCode = source?.currency ?? 'EUR';
  const decimals = currencyDecimals[currency];

  const press = (key: string) => {
    verify('total');
    touch('amount');
    setAmount(current => pressCalculatorKey(current, key, decimalSeparator, decimals));
  };

  function suggestFromMerchant() {
    if (!data) return;
    const choices = receiptSuggestions(data, merchantRules, merchant, amount ? currency : undefined);
    if (!parsed?.checkCurrency && !verified.account && choices.accountId) { setAccountId(choices.accountId); verify('account'); }
    if (!verified.category && choices.category) { setCategory(choices.category); verify('category'); }
  }

  function changeDate(value: string) { verify('date'); touch('date'); setDate(value); }

  /** A change made by hand while a sentence is written: the sentence keeps away from that field from now on. */
  function touch(field: PhraseField) {
    if (phraseBase.current) phraseTouched.current.add(field);
  }

  /**
   * P7-06: fills the card from the sentence. Every change starts again from the card as it was before the sentence,
   * so deleting a word gives back what it had changed; what the person changed by hand stays. Nothing is saved until
   * "Salva".
   */
  function applyPhrase(text: string) {
    setPhrase(text);
    if (!data) return;
    phraseBase.current ??= { type, amount, accountId, category, date, noteText, refund };
    const base = phraseBase.current;
    const free = (field: PhraseField) => !phraseTouched.current.has(field);
    if (!text.trim()) {
      if (free('type')) setType(base.type);
      if (free('amount')) setAmount(base.amount);
      if (free('account')) setAccountId(base.accountId);
      if (free('category')) setCategory(base.category);
      if (free('date')) setDate(base.date);
      if (free('note')) setNoteText(base.noteText);
      if (free('refund')) setRefund(base.refund);
      setParsedPhrase(undefined);
      phraseBase.current = undefined;
      phraseTouched.current = new Set();
      return;
    }
    const result = parsePhrase(text, {
      language, today: parseAccountingDate(today()), accounts: data.accounts, categories: data.categories, people,
      rules: merchantRules.map(rule => ({ key: rule.merchant_key, categoryId: rule.category_id })),
      defaultAccountId: free('account') ? base.accountId : accountId,
    });
    setParsedPhrase(result);
    const nextType: Kind = free('type') ? result.type ?? base.type : type;
    if (nextType !== type) setParts([]);
    setType(nextType);
    const nextAccount = free('account') ? result.accountId ?? base.accountId : accountId;
    setAccountId(nextAccount);
    const accountCurrency = data.accounts.find(item => item.id === nextAccount)?.currency ?? 'EUR';
    // An amount in another currency than the account's is not copied: the account decides the currency.
    if (free('amount')) {
      setAmount(result.amountMinor !== undefined && (!result.currency || result.currency === accountCurrency)
        ? amountInput({ currency: accountCurrency, minorUnits: result.amountMinor }) : base.amount);
    }
    if (free('category')) {
      const named = result.categoryId ? data.categories.find(item => item.id === result.categoryId)?.name : undefined;
      setCategory(nextType === 'transfer' ? '' : named ?? (nextType === base.type ? base.category : suggestedCategory(data, preferences, nextType, nextAccount)));
    }
    if (free('date')) setDate(result.date ?? base.date);
    if (free('note')) setNoteText(result.note || result.tags.length ? joinNoteAndTags(result.note, result.tags.join(' ')) : base.noteText);
    // "diviso con Marco": half each; a name not yet among the people is added when saving.
    if (free('refund')) {
      if (nextType === 'expense' && result.splitWith) setRefund([{ personId: result.splitWith.personId ?? `new:${result.splitWith.name}`, mode: 'half', amount: '' }]);
      else setRefund(nextType === 'expense' ? base.refund : []);
    }
  }
  function changeAmount(value: string) { verify('total'); touch('amount'); setAmount(value); }

  // Shared text fills a new card once, when the archive is ready. Nothing is saved until "Salva".
  const linkedPhraseApplied = useRef(false);
  const applyLinkedPhrase = useEffectEvent(() => {
    if (linkedPhraseApplied.current || !data) return;
    linkedPhraseApplied.current = true;
    if (editing || duplicateMode || receipt || typeof linkedPhrase !== 'string') return;
    const text = linkedPhrase.replace(/\s+/g, ' ').trim();
    if (text) applyPhrase(text);
  });
  useEffect(() => { applyLinkedPhrase(); }, [data]);

  // Android Back inside a sub-page (date, split, refund, new category) returns to the card and keeps what was typed.
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'android' || panel === 'main') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setPanel('main');
      return true;
    });
    return () => subscription.remove();
  }, [panel]));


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
  const invalidTypedAmount = Boolean((desktop || receipt) && amount.trim() && (total === undefined || total < 0));
  const people = data?.reimbursements.people ?? [];
  const refundAllowed = !editing && type === 'expense';
  const refundOn = refundAllowed && refund.length > 0;
  const shares = refundOn ? resolveRefundShares(total ?? 0, refund, language, currency) : [];
  const refundTotal = refundSummary(total ?? 0, shares);
  const loanOpening = data?.personalLoans.some(loan => loan.account_id === id);
  // P8-01: another member's transfer from its private account into a shared space; only its author changes it.
  const foreignTransfer = editing && !!data?.entries.find(entry => entry.movement.id === id)?.movement.privateTransfer;
  const invalidRefund = refundOn && shares.some(share => share <= 0);
  const splitOn = type !== 'transfer' && parts.length > 1;
  const split = resolveCategorySplit(total ?? 0, parts, language, currency);
  const canSave = Boolean(!invalidRefund && (!splitOn || split.parts) && source && (!receipt || !parsed?.total.value || currency === 'EUR' || verified.total) && total !== undefined && total > 0 && (!editing || version) && (type !== 'transfer' || (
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
      const { note, tag } = noteAndTagsToSave(noteText, loadedNote);
      const receiptMerchant = merchant.trim();
      const details = {
        id: editing && id ? id : newMovementId.current,
        date: parseAccountingDate(date.trim()),
        note: note || (receipt ? receiptMerchant : ''),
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
        movement = { ...details, type, accountId: source.id, amount: money, ...(receiptMerchant ? { merchant: receiptMerchant } : {}),
          ...(splitOn && split.parts ? { categoryParts: split.parts } : {}) };
      } else {
        return;
      }
      const photo = receipt && attach ? await retainPhoto(receipt.photo) : undefined;
      // People named in the sentence and not saved yet are created now.
      const sharePeople = await Promise.all(refund.map(async entry => {
        if (!entry.personId.startsWith('new:')) return entry.personId;
        const name = entry.personId.slice(4);
        const existing = people.find(person => person.name.toLocaleLowerCase() === name.toLocaleLowerCase());
        if (existing) return existing.id;
        const personId = randomUUID();
        await store.savePerson({ id: personId, name, color: nextPersonColor(people) });
        return personId;
      }));
      if (sharePeople.some((personId, index) => personId !== refund[index]!.personId)) {
        // Saved: a second press after a failed save must reuse them, not create them again.
        setRefund(current => current.map((entry, index) => ({ ...entry, personId: sharePeople[index] ?? entry.personId })));
        setData(await store.snapshot());
      }
      try {
        await store.saveMovement(movement, tag, splitOn ? '' : category, editing ? version?.revision : undefined, version?.generation, {
          photo,
          rememberMerchant: Boolean(receipt),
          shares: shares.map((share, index) => ({ personId: sharePeople[index]!, amount: moneyFromMinorUnits(share, source.currency) })),
        });
      } catch (error) {
        if (photo) releasePhoto(photo);
        throw error;
      }
      // A category corrected after the sentence teaches its words: next time "panificio rossi" fills Spesa by itself.
      // Only a real correction teaches: a category chosen by hand after the sentence, different from what it filled.
      if (parsedPhrase && phraseTouched.current.has('category') && type === 'expense' && !splitOn && data) {
        const chosen = data.categories.find(item => item.name === category && item.type === 'expense' && !item.archived);
        const words = parsedPhrase.note.trim();
        if (chosen && chosen.id !== parsedPhrase.categoryId && words && words.split(/\s+/).length <= 3) {
          await store.saveMerchantRule(words, chosen.id).catch(() => undefined);
        }
      }
      if (!editing) await announceSaved(store, movement.id, photo);
      close();
    }, t('Salvataggio non riuscito. Controlla data, importi positivi e conti. Se il movimento è cambiato, riaprilo e riprova.'));
  }

  /** Remembers the category for the next entry and offers to take the new movement back. */
  async function announceSaved(store: LedgerArchive, movementId: string, photo?: string) {
    try {
      const snapshot = await store.snapshot();
      if (type !== 'transfer' && !splitOn) {
        const used = snapshot.categories.find(item => item.name === category && item.type === type && !item.archived);
        if (used) await store.savePreference(type === 'expense' ? 'last_category_expense' : 'last_category_income', used.id);
      }
      const entry = snapshot.entries.find(row => row.movement.id === movementId);
      showToast(t(savedMessages[type]), entry && {
        label: t('Annulla'),
        onPress: () => {
          store.deleteMovement(movementId, entry.revision, snapshot.generation)
            .then(() => { if (photo) releasePhoto(photo); })
            .catch(() => showToast(t('Impossibile annullare. Eliminalo dai movimenti.'), undefined, 'error'));
        },
      });
    } catch {
      showToast(t(savedMessages[type]));
    }
  }

  // P3-03: "Aggiungi spesa" from Siri with everything given is saved as soon as the card is ready.
  useEffect(() => {
    if (!autoSave.current || !canSave || busy) return;
    autoSave.current = false;
    save();
  });

  function saveAsDraft() {
    if (splitOn) return;
    if (invalidTypedAmount) return;
    void run(async store => {
      newMovementId.current ??= randomUUID();
      if (!source && !receipt) throw new Error('Choose a currency account');
      const { note, tag } = splitNoteAndTags(noteText);
      const photo = receipt && attach ? await retainPhoto(receipt.photo) : undefined;
      let draftId: string;
      try {
        draftId = await store.captureDraft({
          externalId: newMovementId.current, source: receipt ? 'receipt' : 'manual',
          details: {
            date: date.trim() && (!receipt || parsed?.date.value || verified.date) ? parseAccountingDate(date.trim()) : null,
            amount: total !== undefined && total > 0 && (currency === 'EUR' || !parsed?.total.value || verified.total)
              ? parseMoney(minorUnitsToDecimal(total, currency), currency) : null,
            accountId: source?.id ?? null, merchant: merchant.trim(), category, note, ...(tag ? { tag } : {}),
          },
        }, photo);
      } catch (error) {
        if (photo) releasePhoto(photo);
        throw error;
      }
      router.dismissTo({ pathname: '/drafts', params: { id: draftId } });
    }, t('Impossibile salvare la bozza. Controlla conto, importo e data.'));
  }

  // Desktop: Enter saves and Esc closes (or leaves the open sub-page).
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (picking || hasOpenLayer()) return;
    if (event.key === 'Escape') {
      // A dialog or picker on top closes first (useEscape in the overlay stops the event before it gets here).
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
    // Capture phase: the Web TextInput stops key events from bubbling, so with the cursor in the amount or the note
    // Esc and Enter never reached a listener on window.
    const onKey = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const title = receipt ? t('Controlla lo scontrino') : ready && editing ? t('Modifica movimento') : ready && duplicateMode ? t('Duplica movimento') : t(titles[type]);
  const symbol = currencySymbol(currency);
  const expression = hasOperator(amount.replace(/^[+−×÷]/, ''));
  const placeholder = `0${decimals ? decimalSeparator + '0'.repeat(decimals) : ''}`;
  const [whole, fraction] = (amount || '0').split(decimalSeparator);
  const showAmountOverlay = !amountFocused && !expression && !invalidTypedAmount && fraction !== undefined;
  const standardAmountSize = amount.length <= 8 ? 54 : amount.length <= 11 ? 44 : amount.length <= 15 ? 36 : 30;
  const amountSize = receipt ? Math.round(standardAmountSize * 0.74) : standardAmountSize;
  const sourceLook = source ? accountAppearance(source) : undefined;
  const destinationLook = destination ? accountAppearance(destination) : undefined;
  const selectedCategory = categories.find(item => item.name === category);
  const partCategory = (categoryId: string) => data?.categories.find(item => item.id === categoryId);
  const partLooks = parts.map(part => categoryLook(partCategory(part.categoryId), type === 'income' ? 'income' : 'expense'));
  const largestPart = split.amounts.reduce((best, value, index) => (value > split.amounts[best]! ? index : best), 0);

  function startSplit() {
    verify('category');
    touch('category');
    setParts([{ categoryId: selectedCategory?.id ?? '', amount: '' }, { categoryId: '', amount: '' }]);
    setPanel('parts');
  }
  function updatePart(index: number, change: Partial<PartEntry>) {
    setParts(current => current.map((part, position) => (position === index ? { ...part, ...change } : part)));
  }
  function addPart() {
    // The new part goes before the last one, which keeps taking the rest.
    setParts(current => [...current.slice(0, -1), { categoryId: '', amount: '' }, current[current.length - 1]!]);
  }
  function removePart(index: number) {
    setParts(current => current.filter((_, position) => position !== index));
  }
  function stopSplit() {
    const kept = partCategory(parts[largestPart]?.categoryId ?? '');
    if (kept && !kept.archived) setCategory(kept.name);
    setParts([]);
    setPanel('main');
  }
  const categoryAppearance = selectedCategory ? categoryLook(selectedCategory) : { icon: 'other' as const, color: color.textSecondary };
  const todayDate = today();
  const otherDay = date !== todayDate && date !== shiftDay(todayDate, -1);
  const dateLabel = date === todayDate ? t('Oggi, {0}', chipDate(date, language))
    : date === shiftDay(todayDate, -1) ? t('Ieri, {0}', chipDate(date, language)) : chipDate(date, language);

  function toggleRefund() {
    touch('refund');
    if (refundOn) { setRefund([]); return; }
    const saved = people.find(person => person.id === preferences.reimbursement_person);
    if (saved) setRefund([defaultRefundEntry(saved.id, preferences.reimbursement_share as ReimbursementShareChoice | undefined)]);
    else setPanel('refund');
  }

  // A person named in the sentence and not yet saved ("new:Giulia") shows with that name until saving creates it.
  const personById = (personId: string) => people.find(person => person.id === personId)
    ?? (personId.startsWith('new:') ? { id: personId, name: personId.slice(4), preferred_treatment: 'shared' as const } : undefined);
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
          {amountInput({ currency, minorUnits: refundTotal.returned })} {symbol}, {t('di tasca tua')} {amountInput({ currency, minorUnits: refundTotal.own })} {symbol}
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
      {!receipt && !editing && !duplicateMode && type === 'expense' && !splitOn && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Salva come bozza')} disabled={busy || invalidTypedAmount} onPress={saveAsDraft} hitSlop={6}>
          <Text style={styles.headerLink}>{t('Bozza')}</Text>
        </Pressable>
      )}
      {editing && !!id && (
        <>
          <Button label={t('Duplica')} icon="copy" variant="secondary" compact disabled={busy}
            onPress={() => router.replace({ pathname: '/movement', params: { id, duplicate: '1', origin } })} />
          {!loanOpening && !foreignTransfer && <IconButton icon="trash" label={t('Elimina')} disabled={busy || pendingDelete} onPress={() => setPendingDelete(true)} />}
        </>
      )}
      <Kbd label="Esc" />
      <IconButton icon="close" label={t('Chiudi')} onPress={close} />
    </View>
  );

  const tiles = (
    <View style={styles.tiles}>
      <ReceiptCheck warn={warn('account')} flex><PickTile label={type === 'transfer' ? t('Da') : t('Dal conto')} value={source?.name ?? t('Scegli')}
        accessibilityLabel={`${t('Conto')}: ${source?.name ?? t('Scegli conto')}`}
        icon={sourceLook?.icon ?? 'bank'} tint={sourceLook?.color ?? color.textSecondary} onPress={() => setPicking('account')} /></ReceiptCheck>
      {type === 'transfer' ? (
        <PickTile label={t('A')} value={destination?.name ?? t('Scegli')}
          accessibilityLabel={`${t('A')}: ${destination?.name ?? t('Scegli destinazione')}`}
          icon={destinationLook?.icon ?? 'bank'} tint={destinationLook?.color ?? color.textSecondary} onPress={() => setPicking('destination')} />
      ) : (
        <ReceiptCheck warn={warn('category')} flex>{splitOn ? (
          <PickTile label={t('Categoria')} value={t('{0} categorie', String(parts.length))}
            accessibilityLabel={`${t('Categoria')}: ${t('{0} categorie', String(parts.length))}`}
            icon={partLooks[largestPart]?.icon ?? 'other'} tint={partLooks[largestPart]?.color ?? color.textSecondary} onPress={() => setPanel('parts')} />
        ) : (
          <PickTile label={t('Categoria')} value={category || t('Scegli')}
            accessibilityLabel={`${t('Categoria')}: ${category || t('Scegli categoria')}`}
            icon={categoryAppearance.icon} tint={categoryAppearance.color} onPress={() => setPicking('category')} />
        )}</ReceiptCheck>
      )}
    </View>
  );

  // "Dividi per categoria" sits under the category (P7-02); once split, one line sums up the parts.
  const splitRow = type !== 'transfer' && (splitOn ? (
    <Pressable accessibilityRole="button" accessibilityLabel={t('Dividi per categoria')} accessibilityHint={t('{0} categorie', String(parts.length))}
      onPress={() => setPanel('parts')} style={[styles.splitSummary, !split.parts && { borderColor: withAlpha(color.negative, 0.5) }]}>
      <IconStack items={partLooks.map(look => ({ icon: look.icon, tint: look.color }))} size={22} base={color.surfaceInset} />
      <Text numberOfLines={1} style={[typography.caption, { flex: 1, color: split.parts ? color.textSecondary : color.negative }]}>
        {split.parts ? parts.map((part, index) => `${partCategory(part.categoryId)?.name ?? '?'} ${amountInput({ currency, minorUnits: split.amounts[index]! })}`).join(' · ')
          : splitProblemText()}
      </Text>
      <Text style={styles.splitLink}>{t('Cambia')}</Text>
    </Pressable>
  ) : (
    <Pressable accessibilityRole="button" accessibilityLabel={t('Dividi per categoria')} onPress={startSplit} hitSlop={6} style={styles.splitAction}>
      <Icon name="grid" size={14} tint={color.textSecondary} />
      <Text style={styles.splitLink}>{t('Dividi per categoria')}</Text>
    </Pressable>
  ));

  function splitProblemText() {
    if (split.problem === 'over') return t('Le parti superano il totale di {0} {1}', amountInput({ currency, minorUnits: split.over }), symbol);
    if (split.problem === 'amount') return t('Scrivi l’importo di ogni parte.');
    return t('Scegli una categoria diversa per ogni parte.');
  }

  const amountBlock = (
    <View style={styles.amountBlock}>
      <View style={styles.amountRow} accessibilityLabel={desktop ? undefined : `${t('Importo')} ${amount || '0'} ${currency}`}>
        {receipt && !!amount && <Text style={[styles.amountText, styles.currency, styles.receiptUnit]}>−</Text>}
        {desktop || receipt ? (
          <View style={[styles.amountField, { maxWidth: receipt && !desktop ? '66%' : '84%' }]}>
            {/* Dim the decimals at rest. The real input renders the text while editing so scrolling follows the caret. */}
            <TextInput value={amount} onChangeText={text => changeAmount(normalizeTypedExpression(text))} inputMode="decimal" autoFocus={!receipt}
              onFocus={() => setAmountFocused(true)} onBlur={() => setAmountFocused(false)}
              placeholder={placeholder} placeholderTextColor={color.textMuted} accessibilityLabel={t('Importo')}
              onSubmitEditing={save}
              style={[styles.amountText, styles.amountInput, showAmountOverlay && styles.amountInputGhost,
                { fontSize: amountSize, width: amountFieldWidth(amount || placeholder, amountSize), maxWidth: '100%' }]} />
            {showAmountOverlay && (
              <Text pointerEvents="none" aria-hidden numberOfLines={1} style={[styles.amountText, styles.amountOverlay, { fontSize: amountSize }]}>
                {whole}<Text style={{ color: color.textSecondary }}>{decimalSeparator}{fraction}</Text>
              </Text>
            )}
          </View>
        ) : expression ? (
          <Text style={[styles.amountText, { fontSize: amountSize }]} numberOfLines={1}>{amount}</Text>
        ) : (
          <Text style={[styles.amountText, { fontSize: amountSize }, !amount && { color: color.textMuted }]} numberOfLines={1}>
            {amount ? whole : '0'}
            {decimals > 0 && <Text style={{ color: color.textSecondary }}>{decimalSeparator}{(fraction ?? '').padEnd(decimals, '0')}</Text>}
          </Text>
        )}
        <Text style={[styles.amountText, styles.currency, receipt && styles.receiptUnit]}>{symbol}</Text>
      </View>
      <Text style={[styles.preview, invalidTypedAmount && { color: color.negative }]} numberOfLines={1} accessibilityLiveRegion="polite">
        {invalidTypedAmount ? t('Controlla l’importo o il calcolo.')
          : expression && total !== undefined ? `= ${amountInput({ currency, minorUnits: total })} ${symbol}` : ' '}
      </Text>
    </View>
  );

  const phraseTint = (part: PhrasePart) => {
    if (part.kind === 'category') return categoryAppearance.color;
    if (part.kind === 'account') return sourceLook?.color ?? color.blue;
    if (part.kind === 'amount' || part.kind === 'type') return type === 'income' ? color.positive : color.negative;
    if (part.kind === 'date') return color.blue;
    if (part.kind === 'split') return color.warning;
    return color.accent;
  };
  const phraseField = !editing && !duplicateMode && !receipt && (
    <View style={{ gap: 6 }}>
      <View style={styles.noteField}>
        <Icon name="edit" size={16} tint={color.textSecondary} />
        <TextInput value={phrase} onChangeText={applyPhrase} editable={!busy} placeholder={t('Scrivi la spesa: 18,40 esselunga ieri carta')}
          placeholderTextColor={color.textMuted} accessibilityLabel={t('Scrivi la spesa')} accessibilityHint={t('Compila la card mentre scrivi; non salva da sola.')}
          autoCapitalize="none" autoCorrect={false} returnKeyType="done" style={styles.noteInput} />
        {!!phrase && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('Cancella la frase')} hitSlop={8} onPress={() => applyPhrase('')}>
            <Icon name="close" size={14} tint={color.textSecondary} />
          </Pressable>
        )}
      </View>
      {!!parsedPhrase?.parts.length && (
        <View style={styles.phraseParts} accessibilityLabel={t('Riconosciuto: {0}', parsedPhrase.parts.map(part => part.text).join(', '))}>
          {parsedPhrase.parts.map((part, index) => (
            <View key={`${part.kind}-${index}`} style={[styles.phrasePart, { borderColor: withAlpha(phraseTint(part), 0.6), backgroundColor: withAlpha(phraseTint(part), 0.14) }]}>
              <View style={[styles.phraseDot, { backgroundColor: phraseTint(part) }]} />
              <Text numberOfLines={1} style={styles.phrasePartText}>{part.text}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );

  const noteField = (
    <View style={styles.noteField}>
      <Icon name="note" size={16} tint={color.textSecondary} />
      <TextInput value={noteText} onChangeText={text => { touch('note'); setNoteText(text); }} editable={!busy} placeholder={t('Nota o #etichetta')} placeholderTextColor={color.textMuted}
        accessibilityLabel={t('Nota')} returnKeyType="done" onSubmitEditing={save} autoCapitalize="sentences" style={styles.noteInput} />
    </View>
  );
  const suggestions = !noteText && type !== 'transfer' ? recentNotes(data, selectedCategory?.id) : [];
  const noteSuggestions = suggestions.length > 0 && (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.suggestions}>
      {suggestions.map(note => (
        <Pressable key={note} accessibilityRole="button" accessibilityLabel={t('Usa la nota «{0}»', note)} onPress={() => setNoteText(note)} style={styles.suggestion}>
          <Icon name="note" size={12} tint={color.textMuted} />
          <Text numberOfLines={1} style={styles.suggestionText}>{note}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );

  const received = type === 'transfer' && source && destination && source.currency !== destination.currency && (
    <View style={styles.noteField}>
      <Icon name="transfer" size={16} tint={color.textSecondary} />
      <TextInput value={destinationAmount} onChangeText={setDestinationAmount} inputMode="decimal" editable={!busy}
        placeholder={t('Importo ricevuto in {0}', destination.currency)} placeholderTextColor={color.textMuted}
        accessibilityLabel={t('Importo ricevuto in {0}', destination.currency)} style={styles.noteInput} />
    </View>
  );

  const chips = (
    <View style={styles.chips}>
      {!receipt && <>
        <Chip label={t('Oggi')} selected={date === todayDate} onPress={() => changeDate(todayDate)} />
        <Chip label={t('Ieri')} selected={date === shiftDay(todayDate, -1)} onPress={() => changeDate(shiftDay(todayDate, -1))} />
      </>}
      <Pressable accessibilityRole="button" accessibilityLabel={t('Data')} accessibilityHint={dateLabel} onPress={() => setPanel('date')}
        style={[styles.chip, otherDay && styles.chipSelected, !receipt && !otherDay && styles.chipIcon]}>
        <Icon name="calendar" size={16} tint={otherDay ? color.onSelected : color.textSecondary} />
        {(receipt || otherDay) && <Text style={[styles.chipText, otherDay && { color: color.onSelected }]} numberOfLines={1}>{dateLabel}</Text>}
      </Pressable>
      {refundAllowed && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Dividi con…')} accessibilityState={{ selected: refundOn }}
          onPress={toggleRefund}
          style={[styles.chip, refundOn && styles.chipSelected]}>
          <Icon name="people" size={16} tint={refundOn ? color.onSelected : color.textSecondary} />
          <Text style={[styles.chipText, refundOn && { color: color.onSelected }]} numberOfLines={1}>{t('Dividi con…')}</Text>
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

  const remove = () => {
    if (!version || !id) return;
    setPendingDelete(false);
    void run(async store => {
      const photo = await store.receiptPhoto('movement', id);
      await store.deleteMovement(id, version.revision, version.generation);
      if (photo) releasePhoto(photo);
      close();
    }, t('Impossibile eliminare il movimento. Potrebbe essere stato modificato o collegato.'));
  };
  const deleteDialog = (
    <ConfirmDialog visible={pendingDelete && !!version && !!id} busy={busy} onClose={() => setPendingDelete(false)} onConfirm={remove}
      title={t(deleteTitles[type])} body={t('Il movimento sparisce dai saldi e dai grafici.')} confirmLabel={t('Elimina')} />
  );

  const footer = (
    <View style={{ gap: 6 }}>
      {invalidRefund && <Text accessibilityRole="alert" style={styles.error}>{t('Inserisci una quota positiva per ogni persona o rimuovila dal rimborso.')}</Text>}
      {splitOn && !split.parts && total !== undefined && total > 0 && <Text accessibilityRole="alert" style={styles.error}>{splitProblemText()}</Text>}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>}
      {foreignTransfer && <Text style={styles.error}>{t('È il trasferimento di un altro membro da un suo conto personale: può modificarlo o eliminarlo solo chi l’ha fatto.')}</Text>}
      <Button label={editing ? t('Salva modifiche') : t(saveLabels[type])} icon="check" variant={receipt ? 'light' : undefined} disabled={busy || !canSave || foreignTransfer} onPress={save}
        shortcut={receipt ? undefined : t('Invio')} />
    </View>
  );

  const pickingDestination = picking === 'destination';
  const pickers = data && (
    <>
      <Picker visible={picking === 'account' || picking === 'destination'} onClose={() => setPicking(undefined)}
        title={pickingDestination ? t('A') : type === 'transfer' ? t('Da') : t('Dal conto')}
        value={pickingDestination ? destinationId : accountId}
        onChange={value => {
          if (pickingDestination) setDestinationId(value);
          else {
            if (receipt && available.find(item => item.id === value)?.currency !== currency) {
              setAmount('');
              setVerified(previous => ({ ...previous, total: false }));
            }
            setAccountId(value);
            verify('account');
            touch('account');
          }
        }}
        options={accountOptions(available.filter(item => item.id !== (pickingDestination ? accountId : type === 'transfer' ? destinationId : null)),
          { balances: data.balances, keep: pickingDestination ? destinationId : accountId })}
        footer={<Button label={t('Nuovo conto')} icon="plus" variant="secondary" compact href="/accounts?create=1" />} />
      <Picker visible={picking === 'category'} onClose={() => setPicking(undefined)} title={t('Categoria')}
        value={selectedCategory?.id ?? ''} searchPlaceholder={t('Cerca categoria')}
        onChange={value => { verify('category'); touch('category'); setCategory(categories.find(item => item.id === value)?.name ?? ''); }}
        options={categoryOptions(categories, { kind: type === 'transfer' ? '' : type })}
        footer={<Button label={t('Nuova categoria')} icon="plus" variant="secondary" compact
          onPress={() => { setPicking(undefined); setCategory(''); verify('category'); touch('category'); setPanel('newCategory'); }} />} />
      <Picker visible={picking === 'part'} onClose={() => setPicking(undefined)} title={t('Categoria della parte')}
        value={parts[partIndex]?.categoryId ?? ''} searchPlaceholder={t('Cerca categoria')}
        onChange={value => updatePart(partIndex, { categoryId: value })}
        options={categoryOptions((data.categories).filter(item => !parts.some((part, index) => index !== partIndex && part.categoryId === item.id)),
          { kind: type === 'transfer' ? '' : type, keep: parts[partIndex]?.categoryId })} />
    </>
  );

  const receiptImage = receipt?.photo.uri ?? savedPhoto;
  const receiptAmount = receipt && <ReceiptCheck warn={warn('total')}>{amountBlock}</ReceiptCheck>;
  const receiptDetails: DraftDetails | undefined = receipt && source && total && total > 0 && (!parsed?.total.value || currency === 'EUR' || verified.total)
    && (parsed?.date.value || verified.date) ? {
      date: parseAccountingDate(date), amount: moneyFromMinorUnits(total, currency),
      accountId: source.id, merchant, note: '', category,
    } : undefined;
  const duplicateCandidate = receiptDetails && linked && data?.entries.find(({ movement }) =>
    !linked.has(movement.id) && matchesExpense(receiptDetails, movement, 2),
  );
  const form = data && (
    <View style={[{ gap: 10 }, desktop && receiptImage && { flex: 2, minWidth: 0 }]}>
      {receipt && <Text style={typography.caption}>{t('Da scontrino del {0}', shortDate(date, language))}</Text>}
      {parsed?.checkCurrency && (!source || !verified.total) && (
        <Text accessibilityRole="alert" style={typography.body}>{t('Valuta estera rilevata. Scegli il conto e inserisci il totale nella valuta del conto.')}</Text>
      )}
      {!desktop && receiptImage && (receipt ? (
        <View style={styles.receiptSummary}>
          <ReceiptImage uri={receiptImage} height={132} style={{ width: 92 }} />
          <View style={{ flex: 1 }}>{receiptAmount}</View>
        </View>
      ) : <ReceiptImage uri={receiptImage} height={180} />)}
      {phraseField}
      {!receipt && <Segmented value={type} onChange={selectType}
        options={(Object.keys(movementTypes) as Kind[]).map(value => ({ value, label: t(movementTypes[value]) }))} />}
      {desktop && receiptAmount}
      {receipt && <ReceiptCheck warn={warn('merchant')}>
        <Field label={t('Esercente')} value={merchant} onChangeText={value => { verify('merchant'); setMerchant(value); }} onBlur={suggestFromMerchant} editable={!busy} />
      </ReceiptCheck>}
      {tiles}
      {splitRow}
      {!receipt && amountBlock}
      {received}
      {noteField}
      {!receipt && noteSuggestions}
      <ReceiptCheck warn={warn('date')}>{chips}</ReceiptCheck>
      {refundRow}
      {receipt && (
        <>
          {receipt.readingFailed && <Text style={styles.error}>{t('Lettura non riuscita. Compila i campi con la foto accanto.')}</Text>}
          {!!parsed?.lines.length && <Text style={typography.caption}>{t('Righe lette: {0}', String(parsed.lines.length))}</Text>}
          <View style={styles.attachRow}>
            <View style={{ flex: 1 }}>
              <Text style={typography.bodyStrong}>{t('Allega la foto')}</Text>
              <Text style={typography.caption}>{t('La foto resta su questo dispositivo.')}</Text>
            </View>
            <Switch value={attach} onValueChange={setAttach} disabled={busy} accessibilityLabel={t('Allega la foto')} />
          </View>
          {/* A payment for later holds one category: these stay hidden while the receipt is split (P7-02). */}
          {duplicateCandidate && !splitOn && <Button label={t('È già questo?')} variant="secondary" disabled={busy} onPress={saveAsDraft} />}
          {!splitOn && <Button label={t('Salva per dopo')} variant="secondary" disabled={busy || invalidTypedAmount} onPress={saveAsDraft} />}
        </>
      )}
      {!receipt && !keyboardOpen && <Keypad onKey={press} onClear={() => changeAmount('')} separator={decimalSeparator} backLabel={t('Cancella')}
        separatorLabel={t('Virgola')} keyHeight={(height < 720 ? 42 : 48) - (refundOn ? 6 : 0)} />}
      {footer}
      {pickers}
    </View>
  );
  const main = data && (
    <View style={{ gap: 10 }} onLayout={event => setMainHeight(event.nativeEvent.layout.height)}>
      {header}
      {desktop && receiptImage ? (
        <View style={styles.receiptColumns}>
          <ReceiptImage uri={receiptImage} />
          {form}
        </View>
      ) : form}
    </View>
  );

  const subPage = (name: string, content: ReactNode) => (
    <View style={{ gap: 10, minHeight: mainHeight || undefined }}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Indietro')} hitSlop={8} onPress={() => setPanel('main')} style={styles.back}>
          <Icon name="back" size={18} tint={color.text} />
        </Pressable>
        <Text accessibilityRole="header" style={[typography.heading, { flex: 1 }]}>{name}</Text>
      </View>
      <View style={{ flex: 1 }}>{content}</View>
    </View>
  );

  const newCategoryPage = (
    <View style={styles.confirmRow}>
      <View style={[styles.noteField, { flex: 1 }]}>
        <TextInput placeholder={t('Nome della nuova categoria')} placeholderTextColor={color.textMuted} value={category} autoFocus
          accessibilityLabel={t('Nome della nuova categoria')} onChangeText={setCategory} editable={!busy}
          onSubmitEditing={() => category.trim() && setPanel('main')} style={styles.noteInput} />
      </View>
      <Button label={t('Fine')} variant="light" disabled={!category.trim()} onPress={() => setPanel('main')} />
    </View>
  );

  const calendar = (
    <View style={{ gap: 12, flex: 1, justifyContent: 'space-between' }}>
      <CalendarGrid value={date} onChange={changeDate} />
      <View style={{ flex: 1 }} />
      <Button label={t('Fatto')} icon="check" variant="light" onPress={() => setPanel('main')} />
    </View>
  );

  function toggleRefundPerson(personId: string) {
    touch('refund');
    setRefund(current => current.some(entry => entry.personId === personId)
      ? current.filter(entry => entry.personId !== personId)
      : [...current, current.length === 0 ? defaultRefundEntry(personId, preferences.reimbursement_share as ReimbursementShareChoice | undefined) : { personId, mode: 'amount', amount: '' }]);
  }
  function updateRefund(personId: string, change: Partial<RefundEntry>) {
    touch('refund');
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
    <View style={{ gap: 12, flex: 1 }}>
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
                {entry ? <Text style={typography.bodyStrong}>{`${amountInput({ currency, minorUnits: shares[index] })} ${symbol}`}</Text>
                  : <Icon name="plus" size={16} tint={color.textSecondary} />}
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
          <Text style={[typography.bodyStrong, refundTotal.returned > 0 && { color: color.positive }]}>{amountInput({ currency, minorUnits: refundTotal.returned })} {symbol}</Text></View>
        <View style={[styles.summaryLine, styles.summaryTotal]}><Text style={typography.bodyStrong}>{t('Di tasca tua')}</Text>
          <Text style={typography.bodyStrong}>{amountInput({ currency, minorUnits: refundTotal.own })} {symbol}</Text></View>
      </View>
      {invalidRefund && <Text accessibilityRole="alert" style={styles.error}>{t('Inserisci una quota positiva per ogni persona o rimuovila dal rimborso.')}</Text>}
      <View style={{ flex: 1 }} />
      <Button label={t('Fatto')} icon="check" variant="light" onPress={() => setPanel('main')} />
    </View>
  );

  const lastPart = parts.length - 1;
  const partsPanel = (
    <View style={{ gap: 12, flex: 1 }}>
      <Text style={typography.caption}>
        {t('Totale {0} {1}. L’ultima parte prende il resto.', amountInput({ currency, minorUnits: total ?? 0 }), symbol)}
      </Text>
      <View style={styles.refundBox}>
        {parts.map((part, index) => {
          const look = partLooks[index]!;
          const name = partCategory(part.categoryId)?.name;
          return (
            <View key={index} style={styles.partRow}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Parte {0}: {1}', String(index + 1), name ?? t('Scegli categoria'))}
                onPress={() => { setPartIndex(index); setPicking('part'); }} style={styles.partCategory}>
                <IconBadge icon={name ? look.icon : 'plus'} tint={name ? look.color : color.textSecondary} size={34} background={name ? undefined : color.surfaceRaised} />
                <Text numberOfLines={1} style={[typography.bodyStrong, { flex: 1 }, !name && { color: color.textSecondary }]}>{name ?? t('Scegli')}</Text>
              </Pressable>
              {index < lastPart ? (
                <View style={[styles.noteField, styles.partAmount]}>
                  <TextInput value={part.amount} onChangeText={text => updatePart(index, { amount: normalizeTypedExpression(text) })} inputMode="decimal"
                    placeholder={placeholder} placeholderTextColor={color.textMuted} accessibilityLabel={t('Importo della parte {0}', String(index + 1))}
                    style={[styles.noteInput, { textAlign: 'right', minWidth: 0, width: '100%' }]} />
                  <Text style={typography.caption}>{symbol}</Text>
                </View>
              ) : (
                <View style={styles.partRest} accessibilityLabel={t('Il resto: {0} {1}', amountInput({ currency, minorUnits: Math.max(0, split.amounts[index] ?? 0) }), symbol)}>
                  <Text style={[typography.bodyStrong, (split.amounts[index] ?? 0) <= 0 && { color: color.negative }]}>
                    {amountInput({ currency, minorUnits: Math.max(0, split.amounts[index] ?? 0) })} {symbol}
                  </Text>
                  <Text style={typography.caption}>{t('il resto')}</Text>
                </View>
              )}
              {parts.length > 2 && <IconButton icon="close" label={t('Rimuovi parte {0}', String(index + 1))} onPress={() => removePart(index)} />}
            </View>
          );
        })}
        <Pressable accessibilityRole="button" accessibilityLabel={t('Aggiungi parte')} onPress={addPart} style={styles.personRow}>
          <IconBadge icon="plus" tint={color.textSecondary} size={34} background={color.surfaceRaised} />
          <Text style={[typography.body, { color: color.textSecondary }]}>{t('Aggiungi parte')}</Text>
        </Pressable>
      </View>
      {!split.parts && <Text accessibilityRole="alert" style={styles.error}>{splitProblemText()}</Text>}
      <View style={{ flex: 1 }} />
      <Button label={t('Fatto')} icon="check" variant="light" onPress={() => setPanel('main')} />
      <Button label={t('Una sola categoria')} variant="secondary" onPress={stopSplit} />
      {/* The pickers live in the main form: the part's category picker must be mounted here too. */}
      {pickers}
    </View>
  );

  const body = !data ? (
    <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[typography.heading, { flex: 1 }]}>{title}</Text>
        <IconButton icon="close" label={t('Chiudi')} onPress={close} />
      </View>
      {archive === null ? <Text style={typography.caption}>{t('L’archivio locale non è disponibile in questo browser. Apri Quadra in HTTPS o da localhost.')}</Text>
        : error ? (
          <ErrorState title={t(error)} onRetry={error === openFailed ? () => { setError(undefined); setAttempt(value => value + 1); } : undefined} />
        ) : (
          <View accessible accessibilityRole="progressbar" accessibilityLabel={t('Apertura archivio…')} style={{ gap: 12 }}>
            <Skeleton width="55%" height={44} round={radius.row} style={{ alignSelf: 'center' }} />
            <Skeleton height={44} round={radius.row} />
            <Skeleton height={44} round={radius.row} />
          </View>
        )}
    </>
  ) : panel === 'newCategory' ? subPage(t('Nuova categoria'), newCategoryPage)
    : panel === 'date' ? subPage(t('Data'), calendar)
    : panel === 'refund' ? subPage(t('Chi ti rimborsa?'), refundPanel)
    : panel === 'parts' ? subPage(t('Dividi per categoria'), partsPanel)
    : main;

  const web = Platform.OS === 'web';
  return (
    <View style={[styles.screen, web && styles.scrim, web && (desktop ? styles.scrimCentered : styles.scrimBottom)]}>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      {web && <Pressable focusable={false} accessible={false} onPress={close} style={StyleSheet.absoluteFill} />}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
        style={[web ? { flexShrink: 1 } : { flex: 1 }, web && desktop && styles.cardDesktopWrap, web && desktop && receiptImage && styles.receiptWide]}>
        <SafeAreaView edges={desktop ? [] : ['bottom', ...(web ? [] : ['left', 'right'] as const), ...(Platform.OS === 'android' || (!web && receipt) ? ['top'] as const : [])]}
          style={[styles.card, web && !desktop && styles.cardSheet, web && desktop && styles.cardDialog, web ? { flexShrink: 1 } : { flex: 1 }]}>
          {web && !desktop && <View style={styles.grabber} />}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }} style={web && { flexGrow: 0, maxHeight: height - (desktop ? space.xxxl : space.xxl) * 2 }}>
            {body}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
      {deleteDialog}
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
        <Text style={typography.bodyStrong} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>{value}</Text>
      </View>
      <Icon name="forward" size={12} tint={color.text} style={{ transform: [{ rotate: '90deg' }] }} />
    </Pressable>
  );
}

/** The desktop amount field grows with the number so the currency symbol stays next to it (tabular digits; 0.57 cut "2300,00"). */
function amountFieldWidth(text: string, fontSize: number) {
  return Math.min(380, Math.max(2, text.length) * fontSize * 0.62 + 6);
}

const styles = StyleSheet.create({
  receiptSummary: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  receiptColumns: { flexDirection: 'row', gap: space.xl },
  receiptWide: { width: 760 },
  attachRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },

  screen: { flex: 1, backgroundColor: color.sheet },
  scrim: { backgroundColor: color.veil },
  scrimBottom: { justifyContent: 'flex-end' },
  scrimCentered: { alignItems: 'center', justifyContent: 'center' },
  cardDesktopWrap: { width: 448, maxWidth: '94%' },
  grabber: { alignSelf: 'center', width: 38, height: 5, borderRadius: radius.pill, backgroundColor: color.borderStrong, marginTop: -6, marginBottom: 2 },
  card: { backgroundColor: color.sheet, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, gap: 10 },
  cardSheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderTopWidth: 1, borderColor: color.border },
  cardDialog: { borderRadius: radius.dialog, borderWidth: 1, borderColor: color.border, padding: 18 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  headerLink: { fontFamily: font.medium, fontSize: 14, color: color.textSecondary, paddingHorizontal: 8, paddingVertical: 10 },
  back: { width: 40, height: 40, borderRadius: radius.round, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: 10 },
  pickTile: { flex: 1, minHeight: 58, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: radius.inset, borderWidth: 1 },
  amountBlock: { alignItems: 'center', paddingTop: 2 },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, justifyContent: 'center', maxWidth: '100%', minHeight: 66 },
  amountText: { fontFamily: font.semibold, fontSize: 54, color: color.text, letterSpacing: -2, fontVariant: ['tabular-nums'] },
  amountInput: { textAlign: 'right', padding: 0, borderWidth: 0, outlineStyle: 'none' } as object,
  amountField: { position: 'relative' },
  // Hide the input text while the overlay draws the amount at rest.
  amountInputGhost: { color: 'transparent', caretColor: color.text } as object,
  amountOverlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, textAlign: 'right' },
  currency: { color: color.textSecondary, fontSize: 34 },
  receiptUnit: { fontSize: 23 },
  preview: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary, minHeight: 16 },
  noteField: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: radius.inset,
    borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset },
  noteInput: { flex: 1, minHeight: 44, fontFamily: font.regular, fontSize: 15, color: color.text, outlineStyle: 'none' } as object,
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border, flexShrink: 1 },
  chipSelected: { backgroundColor: color.selected, borderColor: color.selected },
  chipIcon: { width: 44, paddingHorizontal: 0, justifyContent: 'center' },
  suggestions: { flexDirection: 'row', gap: 6 },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 30, maxWidth: 200, paddingHorizontal: 10, borderRadius: radius.pill,
    backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  suggestionText: { fontFamily: font.medium, fontSize: 12.5, color: color.textSecondary, flexShrink: 1 },
  chipText: { fontFamily: font.semibold, fontSize: 14, color: color.text, flexShrink: 1 },
  refundRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.inset,
    borderWidth: 1, borderColor: withAlpha(color.positive, 0.4), backgroundColor: withAlpha(color.positive, 0.12) },
  refundChange: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: radius.chip, backgroundColor: color.surfaceRaised },
  refundBox: { gap: 10, padding: 12, borderRadius: radius.inset, borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset },
  personRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  phraseParts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  phrasePart: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 24, paddingHorizontal: 8, borderRadius: radius.pill, borderWidth: 1, maxWidth: 200 },
  phraseDot: { width: 6, height: 6, borderRadius: 3 },
  phrasePartText: { fontFamily: font.medium, fontSize: 12.5, color: color.text, flexShrink: 1 },
  splitAction: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 28, paddingHorizontal: 4, marginTop: -4 },
  splitLink: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
  splitSummary: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingHorizontal: 12, borderRadius: radius.inset,
    borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceInset, marginTop: -2 },
  partRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  partCategory: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  partAmount: { width: 128, minHeight: 44, paddingHorizontal: 10, gap: 6 },
  partRest: { width: 128, alignItems: 'flex-end', paddingRight: 10 },
  summaryBox: { gap: 6, padding: 14, borderRadius: radius.inset, backgroundColor: color.surfaceInset },
  summaryLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryTotal: { borderTopWidth: 1, borderTopColor: color.border, paddingTop: 8, marginTop: 2 },
  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  error: { fontFamily: font.regular, fontSize: 13, color: color.negative },
});
