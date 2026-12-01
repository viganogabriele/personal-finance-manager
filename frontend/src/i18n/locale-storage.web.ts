const key = 'quadra-language';

export async function loadLanguage() {
  return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
}

export async function saveLanguage(value: string) {
  window.localStorage.setItem(key, value);
}
