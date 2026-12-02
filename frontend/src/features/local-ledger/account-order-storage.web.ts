const key = 'quadra-account-order';

export async function loadAccountOrder() {
  return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
}

export async function clearAccountOrder() {
  await window.localStorage.removeItem(key);
}
