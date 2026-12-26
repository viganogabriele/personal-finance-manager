import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

/** A shared export stays this long: on Android the other app may still be uploading it when the sheet closes. */
const keptFor = 60 * 60_000;

/** Removes the exports shared before, so plain copies of the archive do not pile up in the cache. */
function removeOldExports() {
  try {
    for (const item of Paths.cache.list()) {
      if (item instanceof File && /^quadra-.*\.(json|csv)$/.test(item.name)
        && Date.now() - (item.lastModified ?? Date.now()) > keptFor) item.delete();
    }
  } catch {
    // A leftover in the cache is no reason to stop this export.
  }
}

export async function shareArchiveFile(text: string, extension: 'json' | 'csv') {
  if (!await isAvailableAsync()) throw new Error('Sharing is unavailable');
  removeOldExports();
  const file = new File(Paths.cache, `quadra-${randomUUID()}.${extension}`);
  try {
    file.create();
    await file.write(text);
    await shareAsync(file.uri, extension === 'json'
      ? { mimeType: 'application/json', UTI: 'public.json' }
      : { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
  } catch (error) {
    // Nothing was handed over: no reason to keep it.
    if (file.exists) file.delete();
    throw error;
  }
}
