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

// 6-digit recovery PIN: a wrapped copy of the private key is kept in
// the database, locked with a key derived from email + PIN. The
// server also checks the PIN (hashed) with an attempt limit before
// handing the wrapped copy back, so guessing is rate limited online
// and the wrapped copy alone does not open without the PIN.
export function isValidRecoveryPin(pin: string): boolean {
  return /^\d{6}$/.test(pin);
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
  // Background save chalte-chalte logout ho jaye to RPC anon ban
  // jata hai aur log me "permission denied" aata hai. Session
  // usi user ka ho tabhi server ko bulao.
  const session = await client.auth?.getSession?.().catch(() => null);
  if (session && session.data?.session?.user?.id !== userId) return false;
  const pair = await getOwnKeyPair(userId);
  if (!pair) return false;
  const wrapped = await wrapKeyPairWithPin(email, pin, pair);
  if (!wrapped) return false;
  const { data, error } = (await withNetworkTimeout(
    client.rpc('set_recovery_pin', { p_pin: pin, p_wrap: wrapped }),
    AUTH_TIMEOUTS.lookupMs,
    'Recovery PIN save',
  )) as { data: unknown; error: unknown };
  if (error || data !== true) return false;
  // Dusri band copy peeche banti rahegi, PIN save is par nahi rukega.
  // Na bane to agli entry par ensureAccountRecoveryWrap phir try karega.
  void saveAccountRecoveryWrap(userId, client).catch(() => false);
  return true;
}

// PIN save peeche chalta rahe to user ko wait na karna pade.
// Gate ko pata rahe ki save chal raha hai, warna woh PIN set
// screen dobara dikha dega. Fail ho jaye to gate ko khabar
// milti hai aur PIN page saaf message ke saath wapas aata hai.
let pinSavePendingFor: string | null = null;
const pinSaveFailListeners = new Set<() => void>();

export function isRecoveryPinSavePending(userId: string): boolean {
  return pinSavePendingFor === userId;
}

export function onRecoveryPinSaveFailed(listener: () => void): () => void {
  pinSaveFailListeners.add(listener);
  return () => { pinSaveFailListeners.delete(listener); };
}

export function saveRecoveryPinInBackground(
  userId: string,
  email: string,
  pin: string,
): void {
  pinSavePendingFor = userId;
  void (async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const ok = await setRecoveryPin(userId, email, pin)
        .catch(() => false);
      if (ok) {
        if (pinSavePendingFor === userId) pinSavePendingFor = null;
        return;
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 2000 * (attempt + 1));
      });
    }
    if (pinSavePendingFor === userId) pinSavePendingFor = null;
    pinSaveFailListeners.forEach((listener) => listener());
  })();
}

// null = pata nahi chala (network/migration pending). Gate aisi
// haalat mein user ko rokta nahi, agli baar phir check hota hai.
export async function hasRecoveryPin(
  client: any = supabase,
): Promise<boolean | null> {
  try {
    const { data, error } = await client.rpc('has_recovery_pin');
    if (error) return null;
    return data === true;
  } catch {
    return null;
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
  // Purana 4-digit PIN set kiya ho to woh bhi khule, naya PIN hamesha 6 digit.
  if (!/^\d{6}$/.test(pin) && !/^\d{4}$/.test(pin)) return false;
  // Key derivation aur server check saath-saath: dono ka time
  // judne ki jagah bade wala hi lagega.
  const pinPairPromise = deriveKeyPairAsync(email, `recovery-pin:${pin}`);
  const { data: wrapped, error } = (await withNetworkTimeout(
    client.rpc('get_recovery_wrap', { p_pin: pin }),
    AUTH_TIMEOUTS.lookupMs,
    'Recovery PIN check',
  )) as { data: unknown; error: unknown };
  if (error || typeof wrapped !== 'string' || !wrapped) return false;
  const pinPair = await pinPairPromise;
  const secretB64 = decryptFrom(
    wrapped,
    bytesToBase64(pinPair.publicKey),
    pinPair.secretKey,
  );
  if (!secretB64) return false;
  const secretKey = base64ToBytes(secretB64);
  if (!secretKey || secretKey.length !== 32) return false;
  const restored = (nacl.box.keyPair as unknown as {
    fromSecretKey: (s: Uint8Array) => KeyPair;
  }).fromSecretKey(secretKey);
  const pair = { publicKey: restored.publicKey, secretKey: restored.secretKey };
  if (!pair) return false;
  await storeRestoredKeyPair(userId, pair);
  return true;
}

// --- Dusra raasta (PIN bhool jaye to bhi data na khoye) ---
// PIN set karte waqt, aur login par data khula ho tab, key ki ek aur
// band copy server par rakhi jati hai. Woh copy sirf tab khulti hai
// jab user email OTP aur apni security details (registration, date of
// birth, phone) dono se confirm ho jaye. Isliye PIN bhoolne par bhi
// journal, gratitude aur messages wapas aa sakte hain, delete kabhi
// nahi hote.
export async function saveAccountRecoveryWrap(
  userId: string,
  client: any = supabase,
): Promise<boolean> {
  const session = await client.auth?.getSession?.().catch(() => null);
  if (session && session.data?.session?.user?.id !== userId) return false;
  const pair = await getOwnKeyPair(userId);
  if (!pair) return false;
  try {
    const { data, error } = await client.rpc('set_account_recovery_wrap', {
      p_secret: bytesToBase64(pair.secretKey),
    });
    return !error && data === true;
  } catch {
    return false;
  }
}

export async function hasAccountRecoveryWrap(
  client: any = supabase,
): Promise<boolean | null> {
  try {
    const { data, error } = await client.rpc('has_account_recovery_wrap');
    if (error) return null;
    return data === true;
  } catch {
    return null;
  }
}

// Data khula ho aur dusri copy na ho to chup-chaap bana do, taaki
// aage PIN/password bhoolne par bhi data safe rahe.
export async function ensureAccountRecoveryWrap(
  userId: string,
  client: any = supabase,
): Promise<void> {
  const has = await hasAccountRecoveryWrap(client);
  if (has === false) await saveAccountRecoveryWrap(userId, client);
}

export interface RecoveryDetails {
  registrationNumber: string;
  dateOfBirth: string;
  phoneNumber: string;
}

// OTP verify ho chuka ho aur details match hon tabhi server band
// copy kholkar deta hai. Galat details par kuch nahi milta.
export async function restoreKeyPairWithDetails(
  userId: string,
  details: RecoveryDetails,
  client: any = supabase,
): Promise<boolean> {
  const { data: secretB64, error } = (await withNetworkTimeout(
    client.rpc('get_account_recovery_wrap', {
      p_registration_number: Number(details.registrationNumber),
      p_date_of_birth: details.dateOfBirth,
      p_phone_number: details.phoneNumber,
    }),
    AUTH_TIMEOUTS.lookupMs,
    'Account recovery check',
  )) as { data: unknown; error: unknown };
  if (error || typeof secretB64 !== 'string' || !secretB64) return false;
  const secretKey = base64ToBytes(secretB64);
  if (!secretKey || secretKey.length !== 32) return false;
  const pair = (nacl.box.keyPair as unknown as {
    fromSecretKey: (s: Uint8Array) => KeyPair;
  }).fromSecretKey(secretKey);
  await storeRestoredKeyPair(userId, { publicKey: pair.publicKey, secretKey: pair.secretKey });
  return true;
}
