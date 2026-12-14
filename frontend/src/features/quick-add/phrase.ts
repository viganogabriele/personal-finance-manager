import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import { dayOffset } from '../../domain/ledger/forecast.ts';
import { currencyDecimals } from '../../domain/ledger/money.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { merchantKey } from '../../domain/ledger/merchant-rule.ts';
import { normalizeAmountInput } from '../../ui/format.ts';
import type { Language } from '../../ui/format.ts';

/**
 * P7-06 · "18,40 esselunga ieri carta": a sentence that fills the add card. Pure and offline: no network, no AI. The
 * parser recognises the amount and currency, the day, the account, the category (by name, synonym or a word the person
 * taught by correcting a category), income words, #tags and "diviso con Marco"; what it does not understand stays in
 * the note. Saving is always the person's choice.
 */

export type PhraseContext = {
  language: Language;
  today: AccountingDate;
  accounts: readonly { id: string; name: string; currency: CurrencyCode; archived?: boolean }[];
  categories: readonly { id: string; name: string; type: 'expense' | 'income'; archived?: boolean }[];
  /** Words taught by the person: merchant key (see merchantKey) → expense category. */
  rules?: readonly { key: string; categoryId: string }[];
  people?: readonly { id: string; name: string }[];
  /** The account already chosen in the card: its currency reads the amount when the sentence names no account. */
  defaultAccountId?: string;
};

export type PhrasePart = { kind: 'amount' | 'date' | 'account' | 'category' | 'type' | 'tag' | 'split'; text: string };

export type PhraseResult = {
  amountMinor?: number;
  currency?: CurrencyCode;
  type?: 'expense' | 'income';
  categoryId?: string;
  accountId?: string;
  date?: AccountingDate;
  note: string;
  tags: string[];
  splitWith?: { personId?: string; name: string };
  /** What was recognised, in the order written, to colour it in the card. */
  parts: PhrasePart[];
};

/** Lower case without accents or surrounding punctuation: "Caffè," → "caffe". */
export function wordKey(word: string) {
  let text = word.toLowerCase();
  try {
    text = text.normalize('NFD').replace(/[̀-ͯ]/g, '');
  } catch {
    // Keep the lower-case text.
  }
  return text.replace(/^[^\p{L}\p{N}#€$£]+|[^\p{L}\p{N}€$£]+$/gu, '');
}

const months: Record<string, number> = {
  gennaio: 1, gen: 1, january: 1, jan: 1, febbraio: 2, feb: 2, february: 2, marzo: 3, mar: 3, march: 3, aprile: 4, apr: 4, april: 4,
  maggio: 5, mag: 5, may: 5, giugno: 6, giu: 6, june: 6, jun: 6, luglio: 7, lug: 7, july: 7, jul: 7, agosto: 8, ago: 8, august: 8, aug: 8,
  settembre: 9, set: 9, sett: 9, september: 9, sep: 9, sept: 9, ottobre: 10, ott: 10, october: 10, oct: 10, novembre: 11, nov: 11,
  november: 11, dicembre: 12, dic: 12, december: 12, dec: 12,
};
const weekdays: Record<string, number> = {
  domenica: 0, sunday: 0, lunedi: 1, monday: 1, martedi: 2, tuesday: 2, mercoledi: 3, wednesday: 3, giovedi: 4, thursday: 4,
  venerdi: 5, friday: 5, sabato: 6, saturday: 6,
};
const currencyWords: Record<string, CurrencyCode> = {
  '€': 'EUR', eur: 'EUR', euro: 'EUR', euros: 'EUR', '$': 'USD', usd: 'USD', dollari: 'USD', dollaro: 'USD', dollar: 'USD', dollars: 'USD',
  '£': 'GBP', gbp: 'GBP', sterline: 'GBP', sterlina: 'GBP', pound: 'GBP', pounds: 'GBP', chf: 'CHF', franchi: 'CHF', yen: 'JPY', jpy: 'JPY',
};
const incomeWords = new Set(['entrata', 'entrate', 'incasso', 'incassato', 'ricevuto', 'ricevuti', 'guadagno', 'stipendio', 'rimborso', 'rimborsato',
  'income', 'received', 'salary', 'paycheck', 'refund', 'refunded', 'earned']);
const expenseWords = new Set(['spesa', 'spese', 'speso', 'pagato', 'uscita', 'expense', 'spent', 'paid']);
const fillers = new Set(['a', 'al', 'alla', 'allo', 'ai', 'agli', 'alle', 'di', 'del', 'della', 'dei', 'per', 'con', 'il', 'lo',
  'la', 'le', 'gli', 'i', 'e', 'ed', 'in', 'su', 'sul', 'sulla', 'ho', 'un', 'una', 'uno', 'at', 'on', 'for', 'the', 'an', 'with', 'to', 'of', 'from',
  'and', 'my', 'col', 'nel', 'nella']);
const splitWords = new Set(['diviso', 'divisa', 'divisi', 'divise', 'split', 'meta', 'half', 'condiviso', 'shared']);

/** Words that point to a kind of category, and how to find it among the person's categories by name. */
const concepts: { words: string[]; category: RegExp; type: 'expense' | 'income' }[] = [
  { words: ['spesa', 'esselunga', 'coop', 'conad', 'lidl', 'carrefour', 'eurospin', 'pam', 'aldi', 'supermercato', 'alimentari', 'groceries', 'grocery',
    'supermarket', 'mercato', 'market', 'frutta', 'verdura'], category: /\bspesa\b|aliment|supermerc|grocer|\bmarket|cibo/, type: 'expense' },
  { words: ['ristorante', 'pizza', 'pizzeria', 'cena', 'pranzo', 'sushi', 'trattoria', 'osteria', 'restaurant', 'dinner', 'lunch', 'takeaway',
    'kebab', 'hamburger', 'burger', 'deliveroo', 'glovo'], category: /ristor|restaurant|food|cena|pranzo|pizz|mangiar/, type: 'expense' },
  { words: ['bar', 'caffe', 'cappuccino', 'colazione', 'brioche', 'cornetto', 'aperitivo', 'spritz', 'coffee', 'breakfast'], category: /\bbar\b|caff|coffee|colaz/, type: 'expense' },
  { words: ['benzina', 'carburante', 'gasolio', 'diesel', 'fuel', 'petrol', 'gasoline', 'distributore', 'eni', 'q8'], category: /benzin|carbur|fuel|auto\b|car\b/, type: 'expense' },
  { words: ['treno', 'metro', 'bus', 'autobus', 'tram', 'taxi', 'uber', 'biglietto', 'train', 'subway', 'trenitalia', 'italo'], category: /trasport|transport|mezzi|metro|treno/, type: 'expense' },
  { words: ['volo', 'aereo', 'hotel', 'airbnb', 'ryanair', 'easyjet', 'flight', 'vacanza', 'vacanze', 'holiday', 'trip'], category: /viagg|travel|vacanz|trip/, type: 'expense' },
  { words: ['affitto', 'condominio', 'ikea', 'rent', 'detersivi', 'ferramenta'], category: /casa|home|affitt|rent/, type: 'expense' },
  { words: ['luce', 'gas', 'bolletta', 'bollette', 'acqua', 'internet', 'fibra', 'electricity', 'bill', 'bills'], category: /bollet|utilit|\bbill/, type: 'expense' },
  { words: ['farmacia', 'medico', 'dentista', 'visita', 'ticket', 'pharmacy', 'doctor', 'dentist', 'medicine'], category: /salut|health|farmac|medic/, type: 'expense' },
  { words: ['palestra', 'gym', 'piscina', 'calcetto', 'padel', 'tennis'], category: /\bsport|palestr|gym|fitness/, type: 'expense' },
  { words: ['scarpe', 'vestiti', 'maglia', 'pantaloni', 'giacca', 'zara', 'shoes', 'clothes', 'shirt'], category: /abbigl|vestit|cloth/, type: 'expense' },
  { words: ['amazon', 'shopping'], category: /shopping|acquist|amazon/, type: 'expense' },
  { words: ['netflix', 'spotify', 'abbonamento', 'subscription', 'disney', 'prime'], category: /abbonam|subscri|streaming/, type: 'expense' },
  { words: ['cinema', 'concerto', 'museo', 'teatro', 'movie', 'concert', 'museum', 'theatre', 'theater'], category: /svago|leisure|divertim|tempo libero/, type: 'expense' },
  { words: ['regalo', 'regali', 'gift', 'present'], category: /regal|gift/, type: 'expense' },
  { words: ['stipendio', 'salary', 'paycheck'], category: /stipend|salar|paga/, type: 'income' },
  { words: ['rimborso', 'refund'], category: /rimbors|refund/, type: 'income' },
  { words: ['interessi', 'interest', 'cedola', 'dividendo', 'dividend'], category: /interess|interest|dividend|cedol/, type: 'income' },
];

type Token = { text: string; key: string; used?: PhrasePart['kind'] | 'filler' };

/** Words for a kind of account, and how to find it by name. */
const accountKinds: [string[], RegExp][] = [
  [['card', 'carta', 'bancomat', 'debit', 'credit'], /cart|card|bancomat/],
  [['cash', 'contanti', 'contante', 'portafoglio', 'wallet'], /contant|cash|portafogl|wallet/],
  [['bank', 'banca', 'conto', 'account'], /conto|bank|banca|account/],
];

function toMinor(numberText: string, currency: CurrencyCode, language: Language) {
  let normalized: string;
  try {
    normalized = normalizeAmountInput(numberText, language, currency);
  } catch {
    try {
      normalized = normalizeAmountInput(numberText, language === 'it' ? 'en' : 'it', currency);
    } catch {
      return undefined;
    }
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return undefined;
  const [whole, fraction = ''] = normalized.split('.');
  const decimals = currencyDecimals[currency];
  if (fraction.length > decimals) return undefined;
  const minor = Number(whole) * 10 ** decimals + Number(fraction.padEnd(decimals, '0') || '0');
  return Number.isSafeInteger(minor) && minor > 0 ? minor : undefined;
}

function safeDate(year: number, month: number, day: number) {
  try {
    return parseAccountingDate(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  } catch {
    return undefined;
  }
}

/** A day and month without year: this year, or last year when it would be in the future. */
function pastDate(today: AccountingDate, month: number, day: number, year?: number) {
  const thisYear = Number(today.slice(0, 4));
  const date = safeDate(year ?? thisYear, month, day);
  if (!date || year !== undefined || date <= today) return date;
  return safeDate(thisYear - 1, month, day);
}

const nameKey = (name: string) => name.split(/\s+/).map(wordKey).filter(Boolean);

/** The longest run of tokens equal to one of the names; the run is marked as used. */
function findName<T extends { name: string }>(tokens: Token[], items: readonly T[], kind: PhrasePart['kind']) {
  let best: { item: T; start: number; length: number } | undefined;
  for (const item of items) {
    const words = nameKey(item.name);
    if (!words.length) continue;
    for (let start = 0; start + words.length <= tokens.length; start++) {
      if (words.every((word, index) => !tokens[start + index]!.used && tokens[start + index]!.key === word)
        && (!best || words.length > best.length)) best = { item, start, length: words.length };
    }
  }
  if (!best) return undefined;
  for (let index = best.start; index < best.start + best.length; index++) tokens[index]!.used = kind;
  return { item: best.item, text: tokens.slice(best.start, best.start + best.length).map(token => token.text).join(' ') };
}

export function parsePhrase(text: string, context: PhraseContext): PhraseResult {
  const result: PhraseResult = { note: '', tags: [], parts: [] };
  const tokens: Token[] = text.trim().split(/\s+/).filter(Boolean).map(word => ({ text: word, key: wordKey(word) }));
  const accounts = context.accounts.filter(account => !account.archived);
  const categories = context.categories.filter(category => !category.archived);
  const parts: (PhrasePart & { index: number })[] = [];
  const mark = (index: number, kind: PhrasePart['kind']) => { tokens[index]!.used = kind; };
  const record = (index: number, kind: PhrasePart['kind'], value: string) => parts.push({ index, kind, text: value });
  const splitIndices: number[] = [];
  /** Tokens that look like a number left for the amount (a day before "mar" is a date only when another number is the amount). */
  const otherNumber = (...except: number[]) => tokens.some((token, position) => !token.used && !except.includes(position)
    && /^[€$£]?\d+(?:[.,]\d+)*([€$£]|eur|euro|usd)?[.,;:!?]?$/i.test(token.text) && !/^\d{4}$/.test(token.key));

  // #tags
  tokens.forEach((token, index) => {
    if (/^#[^\s#]+$/.test(token.text)) {
      const tag = token.text.slice(1).replace(/[.,;:!?]+$/, '');
      if (tag && !result.tags.includes(tag)) result.tags.push(tag);
      mark(index, 'tag');
      record(index, 'tag', token.text);
    }
  });

  // "diviso con Marco", "a metà con Anna", "split with Anna"
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    if (token.used || !splitWords.has(token.key)) continue;
    const withIndex = tokens.findIndex((other, position) => position > index && position <= index + 3 && (other.key === 'con' || other.key === 'with'));
    const nameToken = withIndex > 0 ? tokens[withIndex + 1] : undefined;
    if (!nameToken || nameToken.used) continue;
    const name = nameToken.text.replace(/[.,;:!?]+$/, '');
    const person = context.people?.find(item => wordKey(item.name) === nameToken.key || nameKey(item.name)[0] === nameToken.key);
    result.splitWith = person ? { personId: person.id, name: person.name } : { name: name.charAt(0).toUpperCase() + name.slice(1) };
    // The whole name of a known person ("Anna Bianchi") belongs to the split, not to the note.
    let last = withIndex + 1;
    if (person) {
      for (const word of nameKey(person.name).slice(1)) {
        if (tokens[last + 1] && !tokens[last + 1]!.used && tokens[last + 1]!.key === word) last++;
        else break;
      }
    }
    for (let position = index; position <= last; position++) { tokens[position]!.used = 'split'; splitIndices.push(position); }
    // "a metà": the "a" before belongs to it.
    if (index > 0 && tokens[index - 1]!.key === 'a' && !tokens[index - 1]!.used) { tokens[index - 1]!.used = 'split'; splitIndices.push(index - 1); }
    record(index, 'split', tokens.slice(index, last + 1).map(item => item.text).join(' '));
    break;
  }

  // Dates: "oggi", "ieri", "l'altro ieri", weekdays, "12/11", "2026-11-12", "12 novembre", "november 12".
  const today = context.today;
  for (let index = 0; index < tokens.length && !result.date; index++) {
    const token = tokens[index]!;
    if (token.used) continue;
    const next = tokens[index + 1];
    const raw = token.text.toLowerCase().replace(/[.,;:!?]+$/, '');
    if (token.key === 'oggi' || token.key === 'today') {
      result.date = today; mark(index, 'date'); record(index, 'date', token.text); continue;
    }
    if (token.key === 'ieri' || token.key === 'yesterday') {
      // "l'altro ieri" / "altro ieri"
      const previous = tokens[index - 1];
      if (previous && !previous.used && /^(l'?altro|l’altro|altro)$/.test(previous.text.toLowerCase())) {
        result.date = dayOffset(today, -2); mark(index - 1, 'date'); mark(index, 'date'); record(index - 1, 'date', `${previous.text} ${token.text}`); continue;
      }
      result.date = dayOffset(today, -1); mark(index, 'date'); record(index, 'date', token.text); continue;
    }
    if (token.key === 'avantieri' || token.key === 'laltroieri') {
      result.date = dayOffset(today, -2); mark(index, 'date'); record(index, 'date', token.text); continue;
    }
    if (token.key === 'day' && next?.key === 'before' && tokens[index + 2]?.key === 'yesterday') {
      result.date = dayOffset(today, -2);
      for (let position = index; position <= index + 2; position++) mark(position, 'date');
      if (tokens[index - 1]?.key === 'the') mark(index - 1, 'date');
      record(index, 'date', 'day before yesterday'); continue;
    }
    if (Object.hasOwn(weekdays, token.key)) {
      const target = weekdays[token.key]!;
      const current = new Date(`${today}T00:00:00Z`).getUTCDay();
      const before = tokens[index - 1]?.key === 'scorso' || tokens[index - 1]?.key === 'last';
      const after = next?.key === 'scorso' || next?.key === 'scorsa';
      // "venerdì" on a Friday is today; "venerdì scorso" is a week ago.
      const back = (current - target + 7) % 7 || (before || after ? 7 : 0);
      result.date = dayOffset(today, -back);
      mark(index, 'date');
      if (before) mark(index - 1, 'date');
      if (after) mark(index + 1, 'date');
      record(index, 'date', token.text); continue;
    }
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (iso) {
      const date = safeDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
      if (date) { result.date = date; mark(index, 'date'); record(index, 'date', token.text); continue; }
    }
    // "12/11" and "12/11/2025": day first, as written in Italy and most of Europe.
    const slash = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(raw);
    if (slash) {
      const year = slash[3] ? (slash[3].length === 2 ? 2000 + Number(slash[3]) : Number(slash[3])) : undefined;
      const month = Number(slash[2]);
      const date = month >= 1 && month <= 12 ? pastDate(today, month, Number(slash[1]), year) : undefined;
      if (date) { result.date = date; mark(index, 'date'); record(index, 'date', token.text); continue; }
    }
    // "12 novembre [2025]" and "november 12"
    // A short month that is also a word ("mar", "set", "may") makes a date only when another number is left for the amount.
    const clearMonth = (word: Token, ...used: number[]) => word.key.length > 4 || otherNumber(...used);
    if (/^\d{1,2}$/.test(raw) && next && Object.hasOwn(months, next.key) && clearMonth(next, index, index + 1)) {
      const yearToken = tokens[index + 2];
      const year = yearToken && /^\d{4}$/.test(yearToken.key) ? Number(yearToken.key) : undefined;
      const date = pastDate(today, months[next.key]!, Number(raw), year);
      if (date) {
        mark(index, 'date'); mark(index + 1, 'date');
        if (year !== undefined) mark(index + 2, 'date');
        record(index, 'date', `${token.text} ${next.text}`); result.date = date; continue;
      }
    }
    if (Object.hasOwn(months, token.key) && next && /^\d{1,2}(st|nd|rd|th)?$/.test(next.key) && clearMonth(token, index, index + 1)) {
      const date = pastDate(today, months[token.key]!, Number(next.key.replace(/\D+$/, '')));
      if (date) { mark(index, 'date'); mark(index + 1, 'date'); record(index, 'date', `${token.text} ${next.text}`); result.date = date; continue; }
    }
  }

  // Account by its full name (longest first); a single word of a name comes after the categories.
  const account = findName(tokens, accounts, 'account');
  if (account) {
    result.accountId = account.item.id;
    parts.push({ index: tokens.findIndex(token => token.used === 'account'), kind: 'account', text: account.text });
  }

  // Currency words and symbols standing alone ("12 euro", "USD 30").
  let currency: CurrencyCode | undefined;
  tokens.forEach((token, index) => {
    if (token.used) return;
    const code = Object.hasOwn(currencyWords, token.key) ? currencyWords[token.key]
      : /^[A-Z]{3}$/.test(token.text) && Object.hasOwn(currencyDecimals, token.text) ? token.text as CurrencyCode : undefined;
    if (code && !currency) {
      currency = code;
      mark(index, 'amount');
    }
  });

  // Amount: a number with a currency mark, else one with decimals, else the first number left.
  type Candidate = { index: number; number: string; symbol?: CurrencyCode; score: number };
  const candidates: Candidate[] = [];
  tokens.forEach((token, index) => {
    if (token.used) return;
    const match = /^([€$£]?)(\d+(?:[.,]\d+)*)([€$£]|eur|euro|usd)?[.,;:!?]?$/i.exec(token.text);
    if (!match) return;
    const symbol = currencyWords[(match[1] || match[3] || '').toLowerCase()];
    const decimals = /[.,]\d{1,2}$/.test(match[2]!);
    const nearCurrency = currency !== undefined && (tokens[index + 1]?.used === 'amount' || tokens[index - 1]?.used === 'amount');
    candidates.push({ index, number: match[2]!, symbol, score: symbol ? 3 : nearCurrency ? 2 : decimals ? 1 : 0 });
  });
  // Two bare whole numbers ("3 birre 12", "pizza per 4 25") are ambiguous: no amount rather than a wrong one.
  const bare = candidates.filter(item => item.score === 0);
  const best = candidates.sort((a, b) => b.score - a.score || a.index - b.index)[0];
  const chosen = best && (best.score > 0 || bare.length === 1) ? best : undefined;
  if (chosen) {
    currency = chosen.symbol ?? currency;
    mark(chosen.index, 'amount');
    record(chosen.index, 'amount', tokens[chosen.index]!.text);
  }

  // Income or expense words.
  let typeWord: 'expense' | 'income' | undefined;
  tokens.forEach((token, index) => {
    if (token.used) return;
    if (incomeWords.has(token.key)) typeWord ??= 'income';
    else if (expenseWords.has(token.key)) typeWord ??= 'expense';
    else return;
    // "stipendio" and "rimborso" are also category words: they stay available for the category below.
    if (!concepts.some(concept => concept.words.includes(token.key))) {
      mark(index, 'type');
      record(index, 'type', token.text);
    }
  });

  // Category: its own name first, then a word the person taught, then a synonym.
  const wanted = (type?: 'expense' | 'income') => categories.filter(category => !type || category.type === type);
  const named = findName(tokens, wanted(typeWord), 'category');
  let category = named?.item;
  if (named) parts.push({ index: tokens.findIndex(token => token.used === 'category'), kind: 'category', text: named.text });
  // One word of a single category's name ("alimentare" for "Spesa alimentare").
  for (let index = 0; index < tokens.length && !category; index++) {
    const token = tokens[index]!;
    if (token.used || token.key.length < 4 || fillers.has(token.key)) continue;
    const matches = wanted(typeWord).filter(item => nameKey(item.name).includes(token.key));
    if (matches.length === 1) {
      category = matches[0];
      mark(index, 'category');
      record(index, 'category', token.text);
    }
  }
  // Words the person taught, read the way they were saved (merchantKey of the words, little words inside included).
  if (!category && context.rules?.length) {
    for (let size = 4; size >= 1 && !category; size--) {
      for (let start = 0; start + size <= tokens.length && !category; start++) {
        const run = tokens.slice(start, start + size);
        if (run.some(token => token.used) || fillers.has(run[0]!.key) || fillers.has(run[size - 1]!.key)) continue;
        const key = merchantKey(run.map(token => token.text).join(' '));
        const rule = context.rules.find(item => item.key === key);
        const found = rule && categories.find(item => item.id === rule.categoryId && (!typeWord || item.type === typeWord));
        if (found) {
          category = found;
          // A taught word is usually the shop: it stays in the note too.
          record(start, 'category', run.map(token => token.text).join(' '));
        }
      }
    }
  }
  if (!category) {
    for (let index = 0; index < tokens.length && !category; index++) {
      const token = tokens[index]!;
      if (token.used === 'category' || token.used === 'amount' || token.used === 'date' || token.used === 'account') continue;
      const concept = concepts.find(item => item.words.includes(token.key) && (!typeWord || item.type === typeWord));
      const found = concept && categories.find(item => item.type === concept.type && concept.category.test(wordKey(item.name)));
      if (found) {
        category = found;
        // A shop or a thing ("esselunga", "pizza") stays in the note; a generic word ("stipendio") does not.
        if (incomeWords.has(token.key) || nameKey(found.name).includes(token.key)) mark(index, 'category');
        record(index, 'category', token.text);
      }
    }
  }
  if (category) result.categoryId = category.id;
  // The type only when a word says it: otherwise the card keeps the tab the person chose.
  result.type = category?.type ?? typeWord;
  if (result.type === 'income' && result.splitWith) {
    // Nobody refunds an income: the words go back to the note.
    result.splitWith = undefined;
    for (const position of splitIndices) tokens[position]!.used = undefined;
    for (let index = parts.length - 1; index >= 0; index--) if (parts[index]!.kind === 'split') parts.splice(index, 1);
  }

  // Account by a distinctive word of one name ("carta" for "Carta Credito" when only one has it), then by a common
  // word for a kind of account ("card", "cash"). After the categories, so "casa" is not taken by "Conto casa".
  for (let index = 0; index < tokens.length && !result.accountId; index++) {
    const token = tokens[index]!;
    if (token.used || token.key.length < 3 || fillers.has(token.key)) continue;
    const kind = accountKinds.find(([words]) => words.includes(token.key))?.[1];
    const matches = accounts.filter(item => nameKey(item.name).includes(token.key));
    const byKind = matches.length ? [] : kind ? accounts.filter(item => kind.test(wordKey(item.name))) : [];
    const found = matches.length === 1 ? matches[0] : !matches.length && byKind.length === 1 ? byKind[0] : undefined;
    if (found) {
      result.accountId = found.id;
      mark(index, 'account');
      record(index, 'account', token.text);
    }
  }

  // The amount in the currency written, else the account's (named, or the one already in the card).
  if (chosen) {
    if (!result.accountId && currency) {
      // Without an account named, a foreign currency picks the (only) account in that currency.
      const inCurrency = accounts.filter(item => item.currency === currency);
      const cardCurrency = context.accounts.find(item => item.id === context.defaultAccountId)?.currency;
      if (inCurrency.length === 1 && cardCurrency !== currency) result.accountId = inCurrency[0]!.id;
    }
    const accountCurrency = context.accounts.find(item => item.id === (result.accountId ?? context.defaultAccountId))?.currency;
    const minorCurrency = currency ?? accountCurrency ?? accounts[0]?.currency ?? 'EUR';
    const minor = toMinor(chosen.number, minorCurrency, context.language);
    if (minor !== undefined) {
      result.amountMinor = minor;
      result.currency = minorCurrency;
    } else {
      tokens[chosen.index]!.used = undefined;
      const position = parts.findIndex(part => part.kind === 'amount');
      if (position >= 0) parts.splice(position, 1);
    }
  }

  // The note: what was not understood, without the little words left alone.
  const words = tokens.filter(token => !token.used).map(token => token.text);
  while (words.length && fillers.has(wordKey(words[0]!))) words.shift();
  while (words.length && fillers.has(wordKey(words[words.length - 1]!))) words.pop();
  result.note = words.join(' ').replace(/[,;:]+$/, '');
  result.parts = parts.sort((a, b) => a.index - b.index).map(({ index: _index, ...part }) => part);
  return result;
}
