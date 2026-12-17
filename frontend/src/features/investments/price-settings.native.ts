import * as SecureStore from 'expo-secure-store';

import type { PriceProviderSettings } from './market-prices';

// iPhone and Android: the key of the free price source lives in the device keychain, like the sync credentials, and
// never leaves this device (not in the archive, backup or sync).
const key = 'quadra-market-price-provider-v1';
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const fallback: PriceProviderSettings = { provider: 'twelvedata', apiKey: '' };

export async function loadPriceProviderSettings(): Promise<PriceProviderSettings> {
  try {
    const raw = await SecureStore.getItemAsync(key, options);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PriceProviderSettings>;
    return { provider: parsed.provider === 'eodhd' ? 'eodhd' : 'twelvedata', apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '' };
  } catch {
    return fallback;
  }
}

export async function storePriceProviderSettings(next: PriceProviderSettings) {
  await SecureStore.setItemAsync(key, JSON.stringify({ provider: next.provider, apiKey: next.apiKey.trim() }), options);
}
