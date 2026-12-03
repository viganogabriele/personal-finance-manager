export type ReceiptPhoto = { uri: string };

export async function retainPhoto(photo: ReceiptPhoto) {
  return photo.uri;
}

export function availablePhoto(reference: string) {
  return reference.startsWith('data:image/jpeg;base64,') ? reference : undefined;
}

export function releasePhoto(_reference: string) {
  // Web photos are stored in the local archive and removed transactionally.
}
