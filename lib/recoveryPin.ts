import nacl from 'tweetnacl';
import { supabase } from '@/lib/supabase';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';
import {
  base64ToBytes,
  bytesToBase64,
  decryptFrom,
  encryptForSelf,
  type KeyPair,
} from '@/lib/privateDataCrypto';
import {
  deriveKeyPairAsync,
  getOwnKeyPair,
  storeRestoredKeyPair,
} from '@/lib/privateData';

// 4-digit recovery PIN: a wrapped copy of the private key is kept in
// the database, locked with a key derived from email + PIN. The
// server also checks the PIN (hashed) with an attempt limit before
// handing the wrapped copy back, so guessing is rate limited online
// and the wrapped copy alone does not open without the PIN.
export function isValidRecoveryPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export async function wrapKeyPairWithPin(
  email: string,
  pin: string,
  pair: KeyPair,
): Promise<string | null> {
  const pinPair = await deriveKeyPairAsync(email, `recovery-pin:${pin}`);
  return encryptForSelf(bytesToBase64(pair.secretKey), pinPair);
}

export async function unwrapKeyPairWithPin(
  email: string,
  pin: string,
  wrapped: string,
): Promise<KeyPair | null> {
  const pinPair = await deriveKeyPairAsync(email, `recovery-pin:${pin}`);
  const secretB64 = decryptFrom(
    wrapped,
    bytesToBase64(pinPair.publicKey),
    pinPair.secretKey,
  );
  if (!secretB64) return null;
  const secretKey = base64ToBytes(secretB64);
  if (!secretKey || secretKey.length !== 32) return null;
  const pair = (nacl.box.keyPair as unknown as {
    fromSecretKey: (s: Uint8Array) => KeyPair;
  }).fromSecretKey(secretKey);
  return { publicKey: pair.publicKey, secretKey: pair.secretKey };
}

export async function setRecoveryPin(
  userId: string,
  email: string,
  pin: string,
  client: any = supabase,
): Promise<boolean> {
  if (!isValidRecoveryPin(pin)) return false;
  const pair = await getOwnKeyPair(userId);
  if (!pair) return false;
  const wrapped = await wrapKeyPairWithPin(email, pin, pair);
  if (!wrapped) return false;
  const { data, error } = (await withNetworkTimeout(
    client.rpc('set_recovery_pin', { p_pin: pin, p_wrap: wrapped }),
    AUTH_TIMEOUTS.lookupMs,
    'Recovery PIN save',
  )) as { data: unknown; error: unknown };
  return !error && data === true;
}

export async function hasRecoveryPin(
  client: any = supabase,
): Promise<boolean> {
  try {
    const { data, error } = await client.rpc('has_recovery_pin');
    return !error && data === true;
  } catch {
    return false;
  }
}

// After a password reset: PIN se purani key wapas laakar is phone par
// rakho aur wahi public key dobara publish karo, taaki purana
// encrypted data khul jaye. Galat PIN par kuch nahi khulta.
export async function restoreKeyPairWithPin(
  userId: string,
  email: string,
  pin: string,
  client: any = supabase,
): Promise<boolean> {
  if (!isValidRecoveryPin(pin)) return false;
  const { data: wrapped, error } = (await withNetworkTimeout(
    client.rpc('get_recovery_wrap', { p_pin: pin }),
    AUTH_TIMEOUTS.lookupMs,
    'Recovery PIN check',
  )) as { data: unknown; error: unknown };
  if (error || typeof wrapped !== 'string' || !wrapped) return false;
  const pair = await unwrapKeyPairWithPin(email, pin, wrapped);
  if (!pair) return false;
  await storeRestoredKeyPair(userId, pair);
  return true;
}
