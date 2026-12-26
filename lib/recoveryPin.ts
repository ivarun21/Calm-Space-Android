import nacl from 'tweetnacl';
import * as SecureStore from 'expo-secure-store';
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
  wouldOverwriteOldPrivateData,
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
  // Restore skip ke baad set kiya naya PIN purani band copy ko
  // galat key se overwrite kabhi nahi karega: purana data band
  // hai to ye save rukta hai, PIN phone par pending rehta hai
  // aur purana data khulte hi sahi key band ho jati hai.
  if (await wouldOverwriteOldPrivateData(userId, pair)) return false;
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
// Varun (25 Dec 2026): PIN daal diya phir bhi baar-baar maang
// raha tha aur "check your connection" wala error aata tha,
// kyunki save fail hote hi PIN page wapas aa jata tha aur app
// band karne par pending save bhool jata tha. Ab PIN pehle
// phone ke secure hisse mein rakh liya jata hai; database mein
// save na ho to bhi page wapas nahi aata, app peeche ruk-ruk
// kar try karta rehta hai aur internet aate hi apne aap save
// ho jata hai. App dobara khule to wahi pending PIN wahi se
// aage save hota hai, user se dobara nahi maanga jata. Save
// pakka ho jane par phone wali copy hat jati hai. Logout par
// bhi hat jati hai (clearPrivateDataKeys).
const pendingPinKey = (userId: string) => `calm.pinPendingSave.${userId}`;

interface PendingPinSave { email: string; pin: string }

async function readPendingPinSave(
  userId: string,
): Promise<PendingPinSave | null> {
  try {
    const raw = await SecureStore.getItemAsync(pendingPinKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingPinSave>;
    if (!parsed.email || !parsed.pin || !isValidRecoveryPin(parsed.pin)) {
      return null;
    }
    return { email: parsed.email, pin: parsed.pin };
  } catch {
    return null;
  }
}

export async function hasPendingRecoveryPinSave(
  userId: string,
): Promise<boolean> {
  return (await readPendingPinSave(userId)) !== null;
}

const pinSaveRunningFor = new Set<string>();

export function isRecoveryPinSavePending(userId: string): boolean {
  return pinSaveRunningFor.has(userId);
}

function runPendingPinSave(userId: string): void {
  if (pinSaveRunningFor.has(userId)) return;
  pinSaveRunningFor.add(userId);
  void (async () => {
    let waitMs = 2000;
    try {
      for (;;) {
        const pending = await readPendingPinSave(userId);
        // Phone wali copy hat gayi (save ho gaya ya logout):
        // peeche wala kaam band.
        if (!pending) return;
        const ok = await setRecoveryPin(userId, pending.email, pending.pin)
          .catch(() => false);
        if (ok) {
          // Beech mein naya PIN aa gaya ho to use mat hatao,
          // woh agle chakkar mein save hoga.
          const latest = await readPendingPinSave(userId);
          if (latest && latest.pin === pending.pin
            && latest.email === pending.email) {
            await SecureStore.deleteItemAsync(pendingPinKey(userId))
              .catch(() => undefined);
            return;
          }
          waitMs = 2000;
          continue;
        }
        await new Promise<void>((resolve) => {
          setTimeout(resolve, waitMs);
        });
        waitMs = Math.min(waitMs * 2, 60_000);
      }
    } finally {
      pinSaveRunningFor.delete(userId);
    }
  })();
}

export function saveRecoveryPinInBackground(
  userId: string,
  email: string,
  pin: string,
): void {
  if (!isValidRecoveryPin(pin)) return;
  void (async () => {
    // Pehle phone par rakho, phir peeche save chalao: beech
    // mein app band ho jaye to bhi PIN yaad rahega.
    await SecureStore.setItemAsync(
      pendingPinKey(userId),
      JSON.stringify({ email, pin } satisfies PendingPinSave),
    ).catch(() => undefined);
    runPendingPinSave(userId);
  })();
}

// App khulne par: pichhli baar ka pending PIN phone par pada
// ho to use peeche save karna shuru kar do aur gate ko bata
// do ki PIN set ho chuka hai, page dobara mat dikhao.
export async function resumePendingRecoveryPinSave(
  userId: string,
): Promise<boolean> {
  const pending = await readPendingPinSave(userId);
  if (!pending) return false;
  runPendingPinSave(userId);
  return true;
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
  const pinPairPromise = deriveKeyPairAsync(email, `recovery-pin:${pin}`, { priority: true });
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
  // Dusri band copy bhi purani asal key ki hi rahegi: band data
  // ke upar galat key ki copy kabhi nahi likhi jayegi.
  if (await wouldOverwriteOldPrivateData(userId, pair)) return false;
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
