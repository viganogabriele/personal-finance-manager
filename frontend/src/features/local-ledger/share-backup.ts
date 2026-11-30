import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

export async function shareArchiveFile(text: string, extension: 'json' | 'csv') {
  if (!await isAvailableAsync()) throw new Error('Sharing is unavailable');
  const file = new File(Paths.cache, `quadra-${randomUUID()}.${extension}`);
  try {
    file.create();
    await file.write(text);
    await shareAsync(file.uri, extension === 'json'
      ? { mimeType: 'application/json', UTI: 'public.json' }
      : { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
  } finally {
    if (file.exists) file.delete();
  }
}
