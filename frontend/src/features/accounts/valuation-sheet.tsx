import { useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { basisPoints, contributedOn } from '@/domain/ledger/investments';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import { parseMoney, type Money } from '@/domain/ledger/money';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import { Button, Field, Sheet } from '@/ui/components';
import { DatePicker } from '@/ui/date-picker';
import { formatAmount, normalizeAmountInput } from '@/ui/format';
import { color, space, type } from '@/ui/theme';

import { percentLabel } from './investment-format';

/** "Aggiorna valore": the value of an investment account on a day, with the gross gain in preview (I5). */
export function ValuationSheet({ account, snapshot, archive, onClose, onSaved }: {
  account: LedgerAccount; snapshot: LedgerSnapshot; archive: LedgerArchive; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const { t, language } = useLanguage();
  const [value, setValue] = useState('');
  const [date, setDate] = useState<string>(today());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const decimal = language === 'it' ? ',' : '.';

  const money = useMemo((): Money | null => {
    if (!value.trim()) return null;
    try { return parseMoney(normalizeAmountInput(value, language, account.currency), account.currency); } catch { return null; }
  }, [value, language, account.currency]);
  const preview = useMemo(() => {
    if (!money) return null;
    const refs = new Map(snapshot.accounts.map(item => [item.id, item]));
    const paid = contributedOn(account.id, snapshot.entries.map(entry => entry.movement), refs, date);
    const gain = money.minorUnits - paid;
    return { paid, gain: { currency: account.currency, minorUnits: gain } as Money, basisPoints: basisPoints(gain, paid) };
  }, [money, snapshot, account, date]);
  const existing = snapshot.valuations.find(item => item.account_id === account.id && item.date === date);

  function press(key: string) {
    setValue(previous => {
      if (key === '⌫') return previous.slice(0, -1);
      if (key === decimal) return previous.includes(decimal) ? previous : (previous || '0') + decimal;
      return previous === '0' ? key : previous + key;
    });
  }
  const savingRef = useRef(false);
  async function save() {
    if (!money || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFailed(false);
    try {
      await archive.saveValuation(account.id, date, money);
      await onSaved();
    } catch { setFailed(true); } finally { savingRef.current = false; setSaving(false); }
  }

  return (
    <Sheet visible onClose={onClose} title={t('Aggiorna valore')}>
      <View style={{ gap: space.md }}>
        <Text style={type.caption}>{t('Scrivi il valore di {0} che vedi sul tuo broker o sull’estratto, prima delle tasse.', account.name)}</Text>
        <Field label={t('Valore in {0}', account.currency)} value={value} onChangeText={setValue} keyboardType="decimal-pad" selectTextOnFocus autoFocus />
        {['123', '456', '789', `${decimal}0⌫`].map(keys => (
          <View key={keys} style={{ flexDirection: 'row', gap: space.sm }}>
            {[...keys].map(key => <Button key={key} label={key} spoken={key === decimal ? t('Virgola') : key === '⌫' ? t('Cancella') : undefined} compact variant="secondary" style={{ flex: 1 }} onPress={() => press(key)} />)}
          </View>
        ))}
        <DatePicker value={date} onChange={setDate} max={today()} label={t('Data del valore')} />
        {preview && (
          <Text style={[type.bodyStrong, { color: preview.gain.minorUnits > 0 ? color.positive : color.textSecondary }]}>
            {t('Guadagno lordo')} {formatAmount(preview.gain, language, true)}{preview.basisPoints === null ? '' : ` (${percentLabel(preview.basisPoints, language)})`}
            <Text style={type.caption}>  {t('su {0} versati', formatAmount({ currency: account.currency, minorUnits: preview.paid }, language))}</Text>
          </Text>
        )}
        {existing && <Text style={type.caption}>{t('Esiste già un valore in questa data: verrà sostituito.')}</Text>}
        {failed && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{t('Non sono riuscito a salvare il valore. Riprova.')}</Text>}
        <Button label={t('Salva valore')} disabled={saving || !money} onPress={save} />
      </View>
    </Sheet>
  );
}
