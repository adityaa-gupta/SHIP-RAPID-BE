import crypto from 'crypto';

// AES-256-GCM encryption for partner credentials at rest.
// Key = PARTNER_CREDENTIAL_ENCRYPTION_KEY (32-byte base64). Output format:
//   base64(iv).base64(authTag).base64(ciphertext)
// so a single string can be stored in one DB column and self-describes its parts.

const ALGO = 'aes-256-gcm';
const IV_LEN = 12; // GCM standard

function getKey(): Buffer {
  const raw = process.env.PARTNER_CREDENTIAL_ENCRYPTION_KEY;
  if (!raw) throw new Error('PARTNER_CREDENTIAL_ENCRYPTION_KEY is not configured');
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error('PARTNER_CREDENTIAL_ENCRYPTION_KEY must decode to 32 bytes (base64 of a 32-byte key)');
  }
  return key;
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Malformed encrypted secret');
  const decipher = crypto.createDecipheriv(ALGO, getKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

// Convenience for credential objects (e.g. { token }).
export const encryptJson = (obj: unknown): string => encryptSecret(JSON.stringify(obj));
export const decryptJson = <T = unknown>(payload: string): T => JSON.parse(decryptSecret(payload)) as T;
