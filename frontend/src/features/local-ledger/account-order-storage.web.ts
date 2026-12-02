const key = 'quadra-account-order';

export async function loadAccountOrder() {
  return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
}

export async function saveAccountOrder(value: string) {
  window.localStorage.setItem(key, value);
}
