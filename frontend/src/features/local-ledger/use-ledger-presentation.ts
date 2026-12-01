import type { Money } from '@/domain/ledger/money';
import { useLanguage } from '@/i18n/use-language';

import { amountInput, formatDelta, ledgerFormats } from './presentation';

const formats = {
  it: {
    formatDelta: (money: Money) => formatDelta(money, 'it'),
    amountInput: (money: Money) => amountInput(money, 'it'),
    dateFormat: ledgerFormats.it.date,
    decimalSeparator: ledgerFormats.it.decimal,
  },
  en: {
    formatDelta: (money: Money) => formatDelta(money, 'en'),
    amountInput: (money: Money) => amountInput(money, 'en'),
    dateFormat: ledgerFormats.en.date,
    decimalSeparator: ledgerFormats.en.decimal,
  },
};

export function useLedgerPresentation() {
  const { language, t } = useLanguage();
  return { language, t, ...formats[language] };
}
