const currencyDecimals = {
  EUR: 2,
  USD: 2,
} as const;

export type CurrencyCode = keyof typeof currencyDecimals;

export type Money = Readonly<{
  currency: CurrencyCode;
  minorUnits: number;
}>;

export function parseCurrencyCode(value: string): CurrencyCode {
  if (!Object.hasOwn(currencyDecimals, value)) {
    throw new Error('Unsupported currency code');
  }

  return value as CurrencyCode;
}

export function moneyFromMinorUnits(minorUnits: number, currency: CurrencyCode): Money {
  parseCurrencyCode(currency);
  if (!Number.isSafeInteger(minorUnits)) {
    throw new RangeError('Minor units must be a safe integer');
  }

  return { currency, minorUnits: minorUnits === 0 ? 0 : minorUnits };
}

export function parseMoney(decimal: string, currencyCode: string): Money {
  const currency = parseCurrencyCode(currencyCode);
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(decimal);
  if (!match) {
    throw new Error('Amount must be a decimal number');
  }

  const [, sign, whole, fraction = ''] = match;
  const decimals = currencyDecimals[currency];
  if (fraction.length > decimals) {
    throw new Error('Amount has too many decimal places for its currency');
  }

  // Convert the complete integer string once to avoid decimal floating-point arithmetic.
  const minorUnits = Number(`${sign}${whole}${fraction.padEnd(decimals, '0')}`);
  return moneyFromMinorUnits(minorUnits, currency);
}
