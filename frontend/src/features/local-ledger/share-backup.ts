import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

/** A shared export stays briefly so Android upload targets can read it even after the share sheet closes. */
const exportRetentionMs = 15 * 60_000;
const exportsDirectoryName = 'quadra-exports';

function exportsDirectory() {
  return new Directory(Paths.cache, exportsDirectoryName);
}

/** Removes expired temporary exports (called at startup, on foreground resume and before a new export). */
export function cleanupExpiredExports(maxAgeMs = exportRetentionMs) {
  try {
    const dir = exportsDirectory();
    if (!dir.exists) return;
    const now = Date.now();
    for (const item of dir.list()) {
      if (item instanceof File && /^quadra-.*\.(json|csv)$/.test(item.name)
        && now - (item.lastModified ?? now) > maxAgeMs) {
        item.delete();
      }
    }
  } catch {
    // A leftover in the cache is no reason to interrupt the app or stop an export.
  }
}

export async function shareArchiveFile(text: string, extension: 'json' | 'csv') {
  if (!await isAvailableAsync()) throw new Error('Sharing is unavailable');
  cleanupExpiredExports();
  const dir = exportsDirectory();
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, `quadra-${randomUUID()}.${extension}`);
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
