import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { currencyCodes } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { Chip, SearchField } from '@/ui/components';
import { currencyName } from '@/ui/format';
import { type } from '@/ui/theme';

import { useLedgerPresentation } from './use-ledger-presentation';

const common: CurrencyCode[] = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'CNY'];

export function CurrencyPicker({ value, onChange, disabled }: {
  value: CurrencyCode;
  onChange: (value: CurrencyCode) => void;
  disabled?: boolean;
}) {
  const { t, language } = useLedgerPresentation();
  const [query, setQuery] = useState('');
  const labels = useMemo(() => currencyName('EUR', language) ? { of: (code: string) => currencyName(code, language) } : undefined, [language]);
  const term = query.trim().toLocaleUpperCase(language);
  const choices = term
    ? currencyCodes.filter(code => code.includes(term) || labels?.of(code)?.toLocaleUpperCase(language).includes(term)).slice(0, 12)
    : [...new Set([value, ...common])];

  return (
    <View style={{ gap: 8 }}>
      <Text style={type.label}>{t('Valuta')}{labels ? ` · ${labels.of(value) ?? value}` : ''}</Text>
      <SearchField value={query} onChangeText={setQuery} autoCapitalize="characters" editable={!disabled}
        placeholder={t('Cerca valuta')} accessibilityLabel={t('Cerca valuta')} />
      {choices.length === 0 && <Text style={type.caption}>{t('Nessuna valuta trovata.')}</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {choices.map(code => (
          <Chip key={code} label={term && labels ? `${code} · ${labels.of(code) ?? code}` : code}
            selected={code === value} onPress={disabled ? undefined : () => {
              onChange(code);
              setQuery('');
            }} />
        ))}
      </View>
    </View>
  );
}
