import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { currencyCodes } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { controls, LedgerAction, LedgerField } from './ledger-controls';
import { useLedgerPresentation } from './use-ledger-presentation';

const common: CurrencyCode[] = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'CNY'];

export function CurrencyPicker({ value, onChange, disabled }: {
  value: CurrencyCode;
  onChange: (value: CurrencyCode) => void;
  disabled?: boolean;
}) {
  const { t, language } = useLedgerPresentation();
  const [query, setQuery] = useState('');
  const labels = useMemo(() => typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([language], { type: 'currency' }) : undefined, [language]);
  const term = query.trim().toLocaleUpperCase(language);
  const choices = term
    ? currencyCodes.filter(code => code.includes(term) || labels?.of(code)?.toLocaleUpperCase(language).includes(term)).slice(0, 12)
    : [...new Set([value, ...common])];

  return (
    <View style={controls.card}>
      <LedgerField label={t('Cerca valuta')} value={query} onChangeText={setQuery} autoCapitalize="characters" editable={!disabled} />
      {choices.length === 0 && <Text style={controls.secondary}>{t('Nessuna valuta trovata.')}</Text>}
      <View style={controls.row}>
        {choices.map(code => (
          <LedgerAction key={code} label={term && labels ? `${code} · ${labels.of(code) ?? code}` : code}
            selected={code === value} disabled={disabled} onPress={() => {
              onChange(code);
              setQuery('');
            }} />
        ))}
      </View>
    </View>
  );
}
