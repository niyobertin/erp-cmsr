import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { config } from './config.js';

/**
 * Field-level encryption at rest (CMSR-74: national IDs). AES-256-GCM with a key derived from APP_ENCRYPTION_KEY;
 * every value gets its own random IV. Stored as "v1:" + base64(iv | auth tag | ciphertext). A changed or truncated value
 * fails to decrypt instead of returning garbage. Never log the plain value.
 */
const PREFIX = 'v1:';
let key: Buffer | null = null;
const getKey = () => (key ??= scryptSync(config.APP_ENCRYPTION_KEY, 'cmsr-field-encryption-v1', 32));

export function encryptField(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function decryptField(stored: string): string {
  if (!stored.startsWith(PREFIX)) throw new Error('Not an encrypted field');
  const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
  if (raw.length < 29) throw new Error('Encrypted field is truncated');
  const decipher = createDecipheriv('aes-256-gcm', getKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** "1199880012345678" → "••••5678": what people without hr.manage see. */
export const maskField = (plain: string) => `••••${plain.slice(-4)}`;
