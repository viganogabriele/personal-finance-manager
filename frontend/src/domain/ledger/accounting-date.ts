declare const accountingDateBrand: unique symbol;

export type AccountingDate = string & { readonly [accountingDateBrand]: true };

export function parseAccountingDate(value: string): AccountingDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) {
    throw new Error('Accounting date must be in YYYY-MM-DD format');
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Accounting date must be a valid calendar date');
  }

  return value as AccountingDate;
}
