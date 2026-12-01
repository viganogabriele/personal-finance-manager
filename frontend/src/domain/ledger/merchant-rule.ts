export type MerchantRule = { merchant_key: string; label: string; category_id: string; categoryName: string };

export function merchantKey(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
