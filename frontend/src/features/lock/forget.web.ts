export const canEraseForForgottenCode = true;

function deleteDatabase(name: string, onBlocked: () => void) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = onBlocked;
  });
}

/**
 * Forgotten Web code: the data cannot be shown without it (otherwise the lock would be useless), so the only way back
 * is to erase Quadra from this browser and restore a backup (or link the encrypted sync again). The page reloads empty.
 */
export async function eraseForForgottenCode(onBlocked: () => void) {
  await deleteDatabase('quadra-demo', onBlocked);
  await deleteDatabase('quadra', onBlocked);
  // Theme and language are about the browser, not the archive: they stay.
  const kept = new Set(['quadra.theme', 'quadra-language']);
  for (const key of Object.keys(window.localStorage)) if (key.startsWith('quadra') && !kept.has(key)) window.localStorage.removeItem(key);
  window.sessionStorage.clear();
  window.location.replace('/');
}
