import Storage from 'expo-sqlite/kv-store';

const key = 'quadra-language';

export function loadLanguage() {
  return Storage.getItem(key);
}

export async function saveLanguage(value: string) {
  await Storage.setItem(key, value);
}
