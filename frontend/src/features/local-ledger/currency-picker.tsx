import type { CurrencyCode } from '@/domain/ledger/money';
import { currencyOptions } from '@/features/pickers/options';
import { SelectField } from '@/ui/picker';

import { useLedgerPresentation } from './use-ledger-presentation';

/** Currency field of a form: shows the chosen code and name, and opens the shared picker with search. */
export function CurrencyPicker({ value, onChange, disabled, label }: {
  value: CurrencyCode;
  onChange: (value: CurrencyCode) => void;
  disabled?: boolean;
  label?: string;
}) {
  const { t, language } = useLedgerPresentation();
  return (
    <SelectField label={label ?? t('Valuta')} value={value} disabled={disabled} onChange={code => onChange(code as CurrencyCode)}
      searchPlaceholder={t('Cerca valuta')} options={currencyOptions(language, { sections: { common: t('Più usate'), all: t('Tutte') } })} />
  );
}
