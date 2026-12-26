// Private data encryption (messages, journal, gratitude, booking reason).
//
// NaCl box (Curve25519 + XSalsa20-Poly1305): sender apni private key aur
// receiver ki public key se encrypt karta hai, receiver apni private key
// aur sender ki public key se kholta hai. Database mein sirf ciphertext
// jata hai — database kholne wala bhi asal text nahi padh sakta.
// Journal/gratitude ke liye user apne hi keypair se encrypt karta hai.
//
// Ciphertext format: csenc1.<nonce b64>.<cipher b64>
// Purana plain text bina prefix ke aata hai; decrypt use waisa hi
// lautata hai taaki migration se pehle ka data padha ja sake.

import nacl from 'tweetnacl';

export const ENCRYPTED_PREFIX = 'csenc1.';

/** Placeholder shown when ciphertext cannot be opened on this device.
 *  It is display-only: never save, merge or push it back over the
 *  real ciphertext. */
export const LOCKED_TEXT = 'Private';
// Purane cached entries mein yahi placeholder emoji ke saath tha;
// use bhi locked hi maano, warna woh asli text bankar sync ho jayega.
export const LOCKED_TEXT_LEGACY = '🔒 Private';
export const isLockedText = (value: string) =>
  value.trim() === LOCKED_TEXT || value.trim() === LOCKED_TEXT_LEGACY;

export interface KeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

type RandomSource = (length: number) => Uint8Array;

let randomSource: RandomSource | null = null;

/** App start par expo-crypto ka secure random yahan jodo. */
export function setPrivateDataRandomSource(source: RandomSource): void {
  randomSource = source;
  nacl.setPRNG((x, n) => {
    x.set(source(n).subarray(0, n));
  });
}

function randomBytes(length: number): Uint8Array {
  if (randomSource) return randomSource(length);
  return nacl.randomBytes(length);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}

export function base64ToBytes(text: string): Uint8Array | null {
  const clean = text.replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]*$/.test(clean)) return null;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    buffer = (buffer << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function utf8Encode(text: string): Uint8Array {
  const encoded = unescape(encodeURIComponent(text));
  const bytes = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) bytes[i] = encoded.charCodeAt(i);
  return bytes;
}

function utf8Decode(bytes: Uint8Array): string {
  let encoded = '';
  for (const byte of bytes) encoded += String.fromCharCode(byte);
  return decodeURIComponent(escape(encoded));
}

export function generateKeyPair(): KeyPair {
  const pair = nacl.box.keyPair();
  return { publicKey: pair.publicKey, secretKey: pair.secretKey };
}

/**
 * True only for a well-formed ciphertext (csenc1.<24-byte nonce>.
 * <cipher>), not for any user text that merely starts with the
 * prefix. A journal entry beginning "csenc1.hello" is plain text and
 * must be encrypted like any other, never mistaken for ciphertext
 * that then fails to open and shows as locked.
 */
export function isEncrypted(value: string | null | undefined): boolean {
  if (typeof value !== 'string' || !value.startsWith(ENCRYPTED_PREFIX)) return false;
  const parts = value.slice(ENCRYPTED_PREFIX.length).split('.');
  if (parts.length !== 2) return false;
  const nonce = base64ToBytes(parts[0]);
  const cipher = base64ToBytes(parts[1]);
  // NaCl box: 24-byte nonce, ciphertext is plaintext + 16-byte tag.
  return nonce?.length === nacl.box.nonceLength
    && cipher !== null && cipher.length >= 16;
}

/** Receiver ki public key se encrypt. Galat key par null. */
export function encryptFor(
  plainText: string,
  receiverPublicKeyB64: string,
  senderSecretKey: Uint8Array,
): string | null {
  const receiverPublicKey = base64ToBytes(receiverPublicKeyB64);
  if (!receiverPublicKey || receiverPublicKey.length !== nacl.box.publicKeyLength) {
    return null;
  }
  const nonce = randomBytes(nacl.box.nonceLength);
  const cipher = nacl.box(utf8Encode(plainText), nonce, receiverPublicKey, senderSecretKey);
  return `${ENCRYPTED_PREFIX}${bytesToBase64(nonce)}.${bytesToBase64(cipher)}`;
}

/** Apne liye encrypt (journal, gratitude). */
export function encryptForSelf(plainText: string, pair: KeyPair): string | null {
  return encryptFor(plainText, bytesToBase64(pair.publicKey), pair.secretKey);
}

/**
 * Decrypt. Plain (purana) text waisa hi laut-ta hai. Ciphertext khul
 * na sake to null — caller lock wala text dikhaye, ciphertext kabhi nahi.
 */
export function decryptFrom(
  value: string,
  senderPublicKeyB64: string,
  receiverSecretKey: Uint8Array,
): string | null {
  if (!isEncrypted(value)) return value;
  const parts = value.slice(ENCRYPTED_PREFIX.length).split('.');
  if (parts.length !== 2) return null;
  const nonce = base64ToBytes(parts[0]);
  const cipher = base64ToBytes(parts[1]);
  const senderPublicKey = base64ToBytes(senderPublicKeyB64);
  if (!nonce || !cipher || !senderPublicKey) return null;
  if (nonce.length !== nacl.box.nonceLength) return null;
  if (senderPublicKey.length !== nacl.box.publicKeyLength) return null;
  const opened = nacl.box.open(cipher, nonce, senderPublicKey, receiverSecretKey);
  if (!opened) return null;
  try {
    return utf8Decode(opened);
  } catch {
    return null;
  }
}

export function decryptForSelf(value: string, pair: KeyPair): string | null {
  return decryptFrom(value, bytesToBase64(pair.publicKey), pair.secretKey);
}
