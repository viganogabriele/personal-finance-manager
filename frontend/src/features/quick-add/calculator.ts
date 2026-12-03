import { currencyDecimals } from '../../domain/ledger/money.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { normalizeAmountInput } from '../../ui/format.ts';
import type { Language } from '../../ui/format.ts';

/** Operators of the amount calculator, in the order shown on the keypad. */
export const calculatorOperators = ['+', '−', '×', '÷'] as const;
export type CalculatorOperator = (typeof calculatorOperators)[number];

const operatorPattern = /[+−×÷]/;
const typedOperators: Record<string, CalculatorOperator> = { '+': '+', '-': '−', '−': '−', '*': '×', x: '×', X: '×', '×': '×', '/': '÷', ':': '÷', '÷': '÷' };

export function isOperator(char: string): char is CalculatorOperator {
  return char.length === 1 && operatorPattern.test(char);
}

/** Converts what a keyboard types (`-`, `*`, `/`, `x`) into the calculator's operators, so the desktop field works like the keypad. */
export function normalizeTypedExpression(text: string) {
  let result = '';
  for (const char of text) {
    const operator = typedOperators[char];
    // A leading sign or a doubled operator is dropped: the amount is always positive.
    if (operator) {
      if (result && !isOperator(result.at(-1)!)) result += operator;
      else if (result) result = result.slice(0, -1) + operator;
      continue;
    }
    if (/[\d.,]/.test(char)) result += char;
  }
  return result;
}

/** Applies one keypad key to the expression. `decimals` is the currency precision and `separator` the decimal mark shown. */
export function pressCalculatorKey(expression: string, key: string, separator: string, decimals: number, maxLength = 24) {
  if (key === 'back') return expression.slice(0, -1);
  if (isOperator(key)) {
    if (!expression) return expression;
    return isOperator(expression.at(-1)!) ? expression.slice(0, -1) + key : expression + key;
  }
  const operand = expression.split(operatorPattern).at(-1) ?? '';
  if (key === 'sep') {
    if (decimals === 0 || operand.includes(separator)) return expression;
    return expression + (operand ? '' : '0') + separator;
  }
  const fraction = operand.split(separator)[1];
  if (fraction !== undefined && fraction.length >= decimals) return expression;
  if (operand === '0') return expression.slice(0, -1) + key;
  if (expression.length >= maxLength) return expression;
  return expression + key;
}

export function hasOperator(expression: string) {
  return operatorPattern.test(expression);
}

function scaled(canonical: string, decimals: number) {
  const [whole, fraction = ''] = canonical.split('.');
  return BigInt(whole + fraction.padEnd(decimals, '0').slice(0, decimals));
}

function divideRounded(numerator: bigint, denominator: bigint) {
  const negative = (numerator < 0n) !== (denominator < 0n);
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const quotient = (2n * n + d) / (2n * d);
  return negative ? -quotient : quotient;
}

/**
 * Value of an amount expression in minor units, or `undefined` while it is not a valid amount.
 * Operands are read with `normalizeAmountInput`; × and ÷ come before + and −; a dangling operator is ignored.
 */
export function evaluateAmountExpression(expression: string, language: Language, currency: CurrencyCode): number | undefined {
  const decimals = currencyDecimals[currency];
  const unit = 10n ** BigInt(decimals);
  let text = expression.trim();
  while (text && isOperator(text.at(-1)!)) text = text.slice(0, -1);
  if (!text) return undefined;
  const operands: bigint[] = [];
  const operators: CalculatorOperator[] = [];
  let current = '';
  try {
    for (const char of text) {
      if (isOperator(char)) {
        if (!current) return undefined;
        operands.push(scaled(normalizeAmountInput(current, language, currency), decimals));
        operators.push(char);
        current = '';
      } else {
        current += char;
      }
    }
    operands.push(scaled(normalizeAmountInput(current, language, currency), decimals));
  } catch {
    return undefined;
  }
  // First pass: × and ÷, kept as exact fractions (numerator/denominator) and rounded once per term, so 10÷3×3 is 10.
  const terms: { n: bigint; d: bigint }[] = [{ n: operands[0], d: 1n }];
  const additive: ('+' | '−')[] = [];
  for (let index = 0; index < operators.length; index++) {
    const operator = operators[index];
    const right = operands[index + 1];
    const term = terms[terms.length - 1];
    if (operator === '×') { term.n *= right; term.d *= unit; }
    else if (operator === '÷') {
      if (right === 0n) return undefined;
      term.n *= unit; term.d *= right;
    } else {
      additive.push(operator);
      terms.push({ n: right, d: 1n });
    }
  }
  const values = terms.map(term => divideRounded(term.n, term.d));
  let total = values[0];
  additive.forEach((operator, index) => { total += operator === '+' ? values[index + 1] : -values[index + 1]; });
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < -BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
  return Number(total);
}

/** Canonical decimal text ("12.50") of an amount in minor units, ready for `parseMoney`. */
export function minorUnitsToDecimal(minorUnits: number, currency: CurrencyCode) {
  const decimals = currencyDecimals[currency];
  const sign = minorUnits < 0 ? '-' : '';
  const digits = String(Math.abs(minorUnits)).padStart(decimals + 1, '0');
  return decimals ? `${sign}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : `${sign}${digits}`;
}
