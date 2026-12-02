import { useLanguage } from '@/i18n/use-language';
import { useId, useState } from 'react';
import { Text, View } from 'react-native';

import { Button, Card, CardHeader, Columns, useLayout } from '@/ui/components';
import { color, radius, space, type } from '@/ui/theme';
import { columns, validMapping } from './column-mapping';
import type { CsvMapping } from './column-mapping';
import type { CsvMappingFormProps } from './csv-mapping-form';

function initialMapping(header: string[], storageKey: string): CsvMapping {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as CsvMapping | null;
    if (saved && validMapping(saved, header.length)) return saved;
  } catch {
    // Mapping is optional when browser settings block access to local storage.
  }
  return { positions: columns.map(column => {
    const position = header.findIndex(name => name.trim().toUpperCase() === column);
    return position >= 0 ? position : null;
  }) };
}

export default function CsvMappingForm({ filename, header, busy, onApply }: CsvMappingFormProps) {
  const { t } = useLanguage();
  const storageKey = `quadra-csv-columns:${JSON.stringify(header)}`;
  const [mapping, setMapping] = useState(() => initialMapping(header, storageKey));
  const [status, setStatus] = useState('');
  const formId = useId();
  const { desktop } = useLayout();
  const valid = validMapping(mapping, header.length);

  function pick(label: string, value: number | null | undefined, change: (index: number | null) => void) {
    const id = `${formId}-${label.replaceAll(/[^a-z0-9]/gi, '-')}`;
    return (
      <div key={label} style={{ display: 'grid', gap: space.xs, minWidth: 0 }}>
        <label htmlFor={id} style={type.label}>{t(label)}</label>
        <select id={id} value={value ?? ''} disabled={busy}
          onChange={event => change(event.target.value === '' ? null : Number(event.target.value))}
          style={{
            ...type.body, minHeight: 44, width: '100%', colorScheme: 'dark', backgroundColor: color.surfaceRaised,
            border: `1px solid ${color.border}`, borderRadius: radius.button, padding: space.sm,
          }}>
          <option value="">{t('Scegli una colonna')}</option>
          {header.map((name, index) => <option key={index} value={index}>{index + 1} · {name}</option>)}
        </select>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader icon="edit" title={t('Associa le colonne CSV')} />
      <Text style={type.body}>{filename}</Text>
      <Text style={type.caption}>{t('Usa date GG.MM.AAAA e tipi Spesa, Entrata o Trasferimento. Associa i primi sei campi. Per i trasferimenti servono anche Importo 2 e Valuta 2.')}</Text>
      <div style={{ display: 'grid', gap: space.md, gridTemplateColumns: desktop ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)' }}>
        {columns.map((column, i) => pick(column, mapping.positions[i], index => {
          setMapping(current => ({ ...current, positions: current.positions.map((position, j) => j === i ? index : position) }));
          setStatus('');
        }))}
        {pick('DESTINAZIONE DEI TRASFERIMENTI (se separata)', mapping.transferTarget, index => {
          setMapping(current => ({ ...current, transferTarget: index ?? undefined }));
          setStatus('');
        })}
      </div>
      <Columns gap={space.md}>
        <Button key="preview" label={t('Apri anteprima')} disabled={!valid || busy} onPress={() => onApply(mapping)} />
        <Button key="save" label={t('Salva associazioni per questi CSV')} variant="secondary" disabled={!valid || busy} onPress={() => {
          try {
            localStorage.setItem(storageKey, JSON.stringify(mapping));
            setStatus(t('Associazioni salvate in questo browser.'));
          } catch {
            setStatus(t('Il browser non ha salvato le associazioni. Puoi usarle per questo file.'));
          }
        }} />
      </Columns>
      {!!status && <Text accessibilityLiveRegion="polite" style={type.body}>{status}</Text>}
    </Card>
  );
}
