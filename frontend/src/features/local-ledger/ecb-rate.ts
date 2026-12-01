import { parseReferenceRate } from '../../domain/ledger/planning.ts';

export const ecbSource = 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.it.html';
const dailyFeed = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

export function parseDailyEcbFeed(xml: string) {
  const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]\s*>/.exec(xml)?.[1];
  const rate = /<Cube\s+currency=['"]USD['"]\s+rate=['"]([\d.]+)['"]\s*\/>/.exec(xml)?.[1];
  if (!date || !rate) throw new Error('Missing USD reference rate');
  return parseReferenceRate(date, rate);
}

export async function fetchEcbRate() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(dailyFeed, { signal: controller.signal });
    if (!response.ok) throw new Error('Reference rate unavailable');
    return parseDailyEcbFeed(await response.text());
  } finally {
    clearTimeout(timer);
  }
}
