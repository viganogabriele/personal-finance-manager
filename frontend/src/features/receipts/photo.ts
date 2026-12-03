import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';

export type ReceiptPhoto = { uri: string };

export async function retainPhoto(photo: ReceiptPhoto) {
  // iOS can reclaim these photos, and its device backups exclude the cache directory.
  const folder = new Directory(Paths.cache, 'quadra-receipts');
  folder.create({ idempotent: true, intermediates: true });
  const source = new File(photo.uri);
  const extension = /\.[a-z0-9]+$/i.exec(source.name)?.[0] ?? '.jpg';
  const copy = new File(folder, randomUUID() + extension);
  source.copy(copy);
  return copy.name;
}

export function availablePhoto(reference: string) {
  const photo = new File(Paths.cache, 'quadra-receipts', reference);
  return photo.exists ? photo.uri : undefined;
}

export function releasePhoto(reference: string) {
  const photo = new File(Paths.cache, 'quadra-receipts', reference);
  if (photo.exists) photo.delete();
}
