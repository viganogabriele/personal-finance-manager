import { useState } from 'react';
import { Text, View } from 'react-native';

import { useLanguage } from '@/i18n/use-language';
import { Button, Card, CardHeader, Chip } from '@/ui/components';
import { space, type } from '@/ui/theme';

import { columns, validMapping } from './column-mapping';
import type { CsvMapping } from './column-mapping';

export type CsvMappingFormProps = { filename: string; header: string[]; busy: boolean; onApply: (mapping: CsvMapping) => void };

export default function CsvMappingForm({ filename, header, busy, onApply }: CsvMappingFormProps) {
  const { t } = useLanguage();
  const [mapping, setMapping] = useState<CsvMapping>(() => ({
    positions: columns.map(column => {
      const index = header.findIndex(name => name.trim().toUpperCase() === column);
      return index < 0 ? null : index;
    }),
  }));
  const [open, setOpen] = useState<number>();
  const labels = [...columns, 'DESTINAZIONE DEI TRASFERIMENTI (se separata)'];

  function pick(field: number, position: number | null) {
    setMapping(current => field === columns.length
      ? { ...current, transferTarget: position ?? undefined }
      : { ...current, positions: current.positions.map((value, index) => index === field ? position : value) });
    setOpen(undefined);
  }

  return (
    <Card>
      <CardHeader icon="edit" title={t('Associa le colonne CSV')} />
      <Text style={type.body}>{filename}</Text>
      <Text style={type.caption}>{t('Usa date GG.MM.AAAA e tipi Spesa, Entrata o Trasferimento. Associa i primi sei campi. Per i trasferimenti servono anche Importo 2 e Valuta 2.')}</Text>
      {labels.map((label, field) => {
        const position = field === columns.length ? mapping.transferTarget : mapping.positions[field];
        return (
          <View key={label} style={{ gap: space.sm }}>
            <Text style={type.label}>{t(label)}</Text>
            <Chip label={position == null ? t('Scegli una colonna') : header[position]}
              selected={open === field} onPress={() => setOpen(open === field ? undefined : field)} />
            {open === field && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {field >= 6 && <Chip label={t('Da rimuovere')} onPress={() => pick(field, null)} />}
                {header.map((name, index) => <Chip key={index} label={`${index + 1} · ${name}`}
                  selected={index === position} onPress={() => pick(field, index)} />)}
              </View>
            )}
          </View>
        );
      })}
      <Button label={t('Apri anteprima')} disabled={busy || !validMapping(mapping, header.length)} onPress={() => onApply(mapping)} />
    </Card>
  );
}
