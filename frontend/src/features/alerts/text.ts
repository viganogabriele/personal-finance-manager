import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { formatAmount, shortDate } from '../../ui/format.ts';
import type { Language } from '../../ui/format.ts';
import type { Alert } from '../insights/weekly.ts';

export type AlertContext = {
  t: (message: string, ...values: (string | number)[]) => string;
  language: Language;
  categoryName: (id: string | null) => string;
  accountName: (id: string) => string;
  personName: (id: string) => string;
  /** False while the app lock is on: a notification must show no amount and no category, account or person (P7-01). */
  amounts: boolean;
  /** The card's one-line form: just the figures (a notification has room for a sentence). */
  short?: boolean;
};

export type AlertHref =
  | '/analysis'
  | { pathname: '/movement'; params: { id: string } }
  | { pathname: '/forecast'; params: { account: string } }
  | { pathname: '/reimbursements'; params: { expense: string } };

/** Title, body and destination of an alert: the same words in the card and in the notification. */
export function alertText(alert: Alert, { t, language, categoryName, accountName, personName, amounts, short }: AlertContext) {
  const money = (minorUnits: bigint, currency: CurrencyCode) => formatAmount({ currency, minorUnits }, language);
  const day = (date: string) => shortDate(date, language);
  switch (alert.type) {
    case 'budget': {
      const name = alert.categoryId ? categoryName(alert.categoryId) : t('Tutte le spese');
      return {
        title: !amounts ? (alert.level === 100 ? t('Budget superato') : t('Budget quasi finito'))
          : alert.level === 100 ? t('Budget superato: {0}', name) : t('Budget quasi finito: {0}', name),
        body: amounts && short ? t('{0} di {1}', money(alert.spent, alert.currency), money(alert.limit, alert.currency))
          : amounts ? t('Hai speso {0} su {1} questo mese.', money(alert.spent, alert.currency), money(alert.limit, alert.currency))
          : alert.level === 100 ? t('Hai superato il limite del mese.') : t('Hai usato l’80 % del limite del mese.'),
        href: '/analysis' as AlertHref,
      };
    }
    case 'unusual':
      return {
        title: amounts ? t('Spesa insolita: {0}', categoryName(alert.categoryId)) : t('Spesa insolita'),
        body: amounts && short ? t('{0}, di solito {1}', money(alert.amount, alert.currency), money(alert.typical, alert.currency))
          : amounts ? t('{0} il {1}, di solito {2}.', money(alert.amount, alert.currency), day(alert.date), money(alert.typical, alert.currency))
          : t('Più del triplo del solito, il {0}.', day(alert.date)),
        href: { pathname: '/movement', params: { id: alert.movementId } } as AlertHref,
      };
    case 'low_balance':
      return {
        title: amounts ? t('{0} sotto zero', accountName(alert.accountId)) : t('Saldo previsto sotto zero'),
        body: amounts && short ? t('{0} il {1}', money(alert.min, alert.currency), day(alert.date))
          : amounts ? t('Il saldo previsto arriva a {0} il {1}.', money(alert.min, alert.currency), day(alert.date))
          : t('Il saldo previsto va sotto zero il {0}.', day(alert.date)),
        href: { pathname: '/forecast', params: { account: alert.accountId } } as AlertHref,
      };
    case 'refund_waiting':
      return {
        title: amounts ? t('Rimborso in attesa: {0}', personName(alert.personId)) : t('Rimborso in attesa'),
        body: amounts && short ? t('{0}, spesa del {1}', money(alert.remaining, alert.currency), day(alert.since))
          : amounts ? t('{0} da ricevere per la spesa del {1}.', money(alert.remaining, alert.currency), day(alert.since))
          : t('Aspetti un rimborso per la spesa del {0}.', day(alert.since)),
        href: { pathname: '/reimbursements', params: { expense: alert.expenseId } } as AlertHref,
      };
  }
}

/** The Sunday evening summary. */
export function weeklyNotificationText(spent: bigint, average: bigint, currency: CurrencyCode, { t, language, amounts }: Pick<AlertContext, 't' | 'language' | 'amounts'>) {
  return {
    title: t('La tua settimana'),
    body: amounts
      ? t('Hai speso {0} negli ultimi 7 giorni, di solito {1}.', formatAmount({ currency, minorUnits: spent }, language), formatAmount({ currency, minorUnits: average }, language))
      : t('Apri Quadra per il riepilogo della settimana.'),
  };
}
