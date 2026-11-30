import { gcm } from '@noble/ciphers/aes.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

const format = 'quadra-encrypted-archive';
const version = 1;
// Version 1 fixes these parameters so a file cannot request arbitrary memory or CPU.
const kdf = { N: 2 ** 16, r: 8, p: 2, dkLen: 32 };
const header = utf8ToBytes(`${format}:${version}`);
const minimumPasswordLength = 12;
const saltLength = 16;
const nonceLength = 12;

function envelope(text: string): Record<string, unknown> {
  const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid backup');
  return data as Record<string, unknown>;
}

export function isEncryptedBackup(text: string) {
  return envelope(text).format === format;
}

function readBytes(value: unknown, length?: number) {
  if (typeof value !== 'string' || !/^[a-f0-9]+$/i.test(value) || value.length % 2 !== 0 ||
    (length !== undefined && value.length !== length * 2)) {
    throw new Error('Invalid encrypted backup field');
  }
  return hexToBytes(value);
}

export async function encryptBackup(plaintext: string, password: string, random: Uint8Array) {
  if ([...password].length < minimumPasswordLength || random.length !== saltLength + nonceLength) {
    throw new Error('Use a password of at least 12 characters and fresh randomness');
  }
  const salt = random.slice(0, saltLength);
  const nonce = random.slice(saltLength);
  const key = await scryptAsync(password, salt, kdf);
  try {
    const encrypted = gcm(key, nonce, header).encrypt(utf8ToBytes(plaintext));
    return JSON.stringify({ format, version, salt: bytesToHex(salt), nonce: bytesToHex(nonce), data: bytesToHex(encrypted) });
  } finally {
    key.fill(0);
  }
}

export async function decryptBackup(text: string, password: string) {
  const input = envelope(text);
  if (input.format !== format || input.version !== version) throw new Error('Unsupported encrypted backup');
  const salt = readBytes(input.salt, saltLength);
  const nonce = readBytes(input.nonce, nonceLength);
  const data = readBytes(input.data);
  const key = await scryptAsync(password, salt, kdf);
  try {
    const plaintext = gcm(key, nonce, header).decrypt(data);
    return new TextDecoder().decode(plaintext);
  } finally {
    key.fill(0);
  }
}
