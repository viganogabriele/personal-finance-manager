import type { IconName } from '../../ui/icon.tsx';

/**
 * Where a movement can come from. The "Come vuoi aggiungere?" menu of the + (and of "Nuova spesa" on desktop) is
 * built from this list (see ridisegno-v2/ARCHITETTURA.md → Registro delle fonti di inserimento).
 * Manual sources open the add card and save at once; automatic ones produce drafts for "Da rivedere".
 * Labels are Italian keys of t('…'). Pure data: also imported by the Node tests.
 */
export type SourceId = 'expense' | 'income' | 'transfer' | 'receipt' | 'recurring' | 'import' | 'wallet';

export type Source = {
  id: SourceId;
  label: string;
  hint: string;
  icon: IconName;
  kind: 'manual' | 'automatic';
  group: 'write' | 'automatic' | 'plan';
  /** Route and params to open; absent while the source is not available yet. */
  route?: { pathname: string; params?: Record<string, string> };
  /** Shown but not usable yet, with "In arrivo". */
  soon?: boolean;
};

export const sources: readonly Source[] = [
  { id: 'expense', label: 'Spesa', hint: 'Tocco sul +', icon: 'expense', kind: 'manual', group: 'write',
    route: { pathname: '/movement', params: { origin: 'tabs' } } },
  { id: 'income', label: 'Entrata', hint: 'Stipendio, regali, vendite', icon: 'income', kind: 'manual', group: 'write',
    route: { pathname: '/movement', params: { origin: 'tabs', kind: 'income' } } },
  { id: 'transfer', label: 'Trasferimento', hint: 'Tra i tuoi conti, anche in valute diverse', icon: 'transfer', kind: 'manual', group: 'write',
    route: { pathname: '/movement', params: { origin: 'tabs', kind: 'transfer' } } },
  { id: 'receipt', label: 'Scontrino', hint: 'Scatta o scegli una foto', icon: 'receipt', kind: 'automatic', group: 'automatic',
    route: { pathname: '/receipt' } },
  { id: 'import', label: 'Importa file', hint: 'CSV o export di 1Money', icon: 'upload', kind: 'automatic', group: 'automatic',
    route: { pathname: '/import' } },
  { id: 'wallet', label: 'Pagamenti automatici', hint: 'Apple Pay su iPhone, scorciatoie su Android', icon: 'contactless', kind: 'automatic', group: 'automatic',
    route: { pathname: '/apple-pay' } },
  { id: 'recurring', label: 'Ricorrente', hint: 'Affitto, abbonamenti, rate', icon: 'repeat', kind: 'manual', group: 'plan',
    route: { pathname: '/subscriptions' } },
];

export const sourceGroups = [
  { id: 'write', label: 'Scrivi tu' },
  { id: 'automatic', label: 'In automatico' },
  { id: 'plan', label: 'Pianifica' },
] as const;

/** The source the + opens with a single tap. */
export const defaultSource = sources[0];
