const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function encodeDeviceToken(bytes: Uint8Array) {
  if (bytes.length !== 32) throw new Error('A device token must have 256 bits');
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1] ?? 0;
    const third = bytes[index + 2] ?? 0;
    result += alphabet[first >> 2] + alphabet[((first & 3) << 4) | (second >> 4)];
    if (index + 1 < bytes.length) result += alphabet[((second & 15) << 2) | (third >> 6)];
    if (index + 2 < bytes.length) result += alphabet[third & 63];
  }
  return result;
}
