import type { CsvMapping } from './column-mapping';

export type CsvMappingFormProps = { filename: string; header: string[]; busy: boolean; onApply: (mapping: CsvMapping) => void };

export default function CsvMappingForm(_: CsvMappingFormProps) {
  return null;
}
