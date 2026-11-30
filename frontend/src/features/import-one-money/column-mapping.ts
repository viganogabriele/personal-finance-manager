import { readCsvRows } from './csv.ts';

export const columns = [
  'DATA', 'TIPOLOGIA', 'DAL CONTO', 'AL CONTO/ALLA CATEGORIA', 'IMPORTO',
  'VALUTA', 'IMPORTO 2', 'VALUTA 2', 'TAG', 'NOTE',
] as const;

export type CsvMapping = { positions: (number | null)[]; transferTarget?: number };

export function csvHeader(text: string) {
  const header = readCsvRows(text).next().value;
  return header && 'fields' in header ? header.fields : null;
}

export function validMapping(mapping: CsvMapping, width: number) {
  if (!Array.isArray(mapping.positions) || mapping.positions.length !== columns.length) return false;
  const { positions, transferTarget } = mapping;
  if (positions.slice(0, 6).some(index => index === null) || (positions[6] === null) !== (positions[7] === null)) return false;
  const indexes = [...positions.filter(index => index !== null), ...(transferTarget === undefined ? [] : [transferTarget])];
  return indexes.every(index => Number.isInteger(index) && index >= 0 && index < width) && new Set(indexes).size === indexes.length;
}

export function mappedValues(row: readonly string[], { positions, transferTarget }: CsvMapping) {
  const fields = positions.map(position => position === null ? '' : row[position]);
  if (transferTarget !== undefined && fields[1]?.trim() === 'Trasferimento') {
    fields[3] = row[transferTarget];
  }
  return fields;
}
