// Password-derived private data encryption.
//
// Keypair account password + email se banta hai (PBKDF2-HMAC-SHA512),
// isliye dusre phone par wahi email/password se login karne par wahi
// keypair ban jata hai aur saara encrypted data wahan bhi khul jata
// hai, sync ke saath. Database mein sirf ciphertext (csenc1.) jata
// hai — database kholne wala messages/journal/gratitude/booking
// reason padh nahi sakta. Mood, help messages aur SOS location is
// file ke dayre mein nahi hain, woh visible rehte hain.
//
// Password reset karne par nayi key banegi aur purana encrypted data
// nahi khulega — ye is design ki jaani hui seema hai.

import nacl from 'tweetnacl';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { logger } from './logger';
import {
  base64ToBytes,
  bytesToBase64,
  decryptFrom,
  encryptFor,
  encryptForSelf,
  isEncrypted,
  isLockedText,
  LOCKED_TEXT,
  setPrivateDataRandomSource,
  type KeyPair,
} from './privateDataCrypto';
import { supabase } from './supabase';
import { AUTH_TIMEOUTS, withNetworkTimeout } from './networkTimeout';

setPrivateDataRandomSource((length) => Crypto.getRandomBytes(length));

export { isLockedText, LOCKED_TEXT };
const KDF_ITERATIONS = 30000;

const utf8 = (text: string): Uint8Array => {
  const encoded = unescape(encodeURIComponent(text));
  const bytes = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) bytes[i] = encoded.charCodeAt(i);
  return bytes;
};

// HMAC-SHA512 (tweetnacl mein sirf SHA-512 hash hai).
function hmacSha512(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 128;
  const keyBlock = new Uint8Array(blockSize);
  keyBlock.set(key.length > blockSize ? (nacl as unknown as { hash: (m: Uint8Array) => Uint8Array }).hash(key) : key);
  const inner = new Uint8Array(blockSize + message.length);
  const outerPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i += 1) {
    inner[i] = keyBlock[i] ^ 0x36;
    outerPad[i] = keyBlock[i] ^ 0x5c;
  }
  inner.set(message, blockSize);
  const innerHash = (nacl as unknown as { hash: (m: Uint8Array) => Uint8Array }).hash(inner);
  const outer = new Uint8Array(blockSize + innerHash.length);
  outer.set(outerPad);
  outer.set(innerHash, blockSize);
  return (nacl as unknown as { hash: (m: Uint8Array) => Uint8Array }).hash(outer);
}

/** Password + email se wahi keypair har phone par. */
export function deriveKeyPair(email: string, password: string): KeyPair {
  const salt = utf8(`calm-space-private-v1:${email.trim().toLowerCase()}`);
  // Set-password fields cap input at 72 characters (bcrypt's limit).
  // Deriving from a longer password typed at login would silently
  // make a different key than the one made at registration, so the
  // same 72-character cap applies here whatever field collected it.
  const passwordBytes = utf8(password.slice(0, 72));
  const first = new Uint8Array(salt.length + 4);
  first.set(salt);
  first[first.length - 1] = 1;
  let u = hmacSha512(passwordBytes, first);
  const derived = new Uint8Array(u);
  for (let i = 1; i < KDF_ITERATIONS; i += 1) {
    u = hmacSha512(passwordBytes, u);
    for (let j = 0; j < derived.length; j += 1) derived[j] ^= u[j];
  }
  const pair = (nacl.box.keyPair as unknown as { fromSecretKey: (s: Uint8Array) => KeyPair }).fromSecretKey(derived.subarray(0, 32));
  return { publicKey: pair.publicKey, secretKey: pair.secretKey };
}

/**
 * Same derivation as deriveKeyPair, but yielding to the UI thread
 * every chunk. 30,000 synchronous PBKDF2 iterations froze old phones
 * for seconds during signup/login: the loading button looked stuck
 * even though work was progressing. Chunked, the spinner keeps
 * animating and the screen stays responsive. Output is identical.
 */
// PIN wala derive pehle: login wala unlock bhi peeche wahi
// bhaari kaam karta hai, dono saath chalein to sahi PIN ke
// baad bhi Home der se khulta tha (Varun, 26 Dec 2026).
// Priority wala kaam kam rukta hai, baaki uske chalte dheere
// chalte hain. Output dono ka bilkul wahi hai.
let priorityDerivations = 0;

export async function deriveKeyPairAsync(
  email: string,
  password: string,
  options?: { priority?: boolean },
): Promise<KeyPair> {
  const priority = options?.priority === true;
  if (priority) priorityDerivations += 1;
  try {
    return await deriveKeyPairChunked(email, password, priority);
  } finally {
    if (priority) priorityDerivations -= 1;
  }
}

async function deriveKeyPairChunked(
  email: string,
  password: string,
  priority: boolean,
): Promise<KeyPair> {
  const salt = utf8(`calm-space-private-v1:${email.trim().toLowerCase()}`);
  const passwordBytes = utf8(password.slice(0, 72));
  const first = new Uint8Array(salt.length + 4);
  first.set(salt);
  first[first.length - 1] = 1;
  let u = hmacSha512(passwordBytes, first);
  const derived = new Uint8Array(u);
  // Har 500 iteration par bina shart rukne se 60 baar timer ka
  // intezaar jud jata tha aur PIN/login ke baad Home der se
  // khulta tha (Varun, 25 Dec 2026). Ab sirf tab ruko jab
  // asal mein ek frame (12ms) ka kaam ho chuka ho: spinner
  // waisa hi ghumta hai, faltu intezaar hat gaya. HMAC ke
  // pad bhi ek hi baar bante hain aur buffer dobara use hote
  // hain, isliye purane phone par memory ka bojh kam hai.
  // Output deriveKeyPair se bilkul wahi hai (test pakka karta hai).
  const blockSize = 128;
  const keyBlock = new Uint8Array(blockSize);
  keyBlock.set(passwordBytes.length > blockSize
    ? (nacl as unknown as { hash: (m: Uint8Array) => Uint8Array }).hash(passwordBytes)
    : passwordBytes);
  const inner = new Uint8Array(blockSize + 64);
  const outer = new Uint8Array(blockSize + 64);
  for (let i = 0; i < blockSize; i += 1) {
    inner[i] = keyBlock[i] ^ 0x36;
    outer[i] = keyBlock[i] ^ 0x5c;
  }
  const hash = (nacl as unknown as { hash: (m: Uint8Array) => Uint8Array }).hash;
  let lastYieldAt = Date.now();
  for (let i = 1; i < KDF_ITERATIONS; i += 1) {
    inner.set(u, blockSize);
    outer.set(hash(inner), blockSize);
    u = hash(outer);
    for (let j = 0; j < derived.length; j += 1) derived[j] ^= u[j];
    if (i % 250 === 0 && Date.now() - lastYieldAt >= (priority ? 50 : 12)) {
      // Hand the JS thread back so the loading UI can paint/animate.
      // PIN wala kaam chal raha ho to login wala derive yahin
      // thoda ruk jata hai, taaki PIN pehle khatm ho.
      const waitMs = !priority && priorityDerivations > 0 ? 30 : 0;
      await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
      lastYieldAt = Date.now();
    }
  }
  const pair = (nacl.box.keyPair as unknown as { fromSecretKey: (s: Uint8Array) => KeyPair }).fromSecretKey(derived.subarray(0, 32));
  return { publicKey: pair.publicKey, secretKey: pair.secretKey };
}

const storageKey = (userId: string) => `calm.privateKey.${userId}`;
const recoveryNeededKey = (userId: string) => `calm.keyRecoveryNeeded.${userId}`;

// Password reset ke baad nayi password wali key purani published key
// se alag hoti hai. Tab purani key overwrite karna purane encrypted
// data ko hamesha ke liye band kar deta, isliye aisi haalat mein flag
// lagta hai aur app recovery PIN maangta hai. Data delete kabhi nahi.
export async function getKeyRecoveryNeeded(userId: string): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(recoveryNeededKey(userId))) === '1';
  } catch {
    return false;
  }
}

export async function markKeyRecoveryNeeded(userId: string): Promise<void> {
  // Naya Forgot matlab purani PIN verification khatm: bind
  // pending nishan bhi hatao, warna gate PIN page skip kar
  // dega. PIN ab ek baar phir aayega, phir nahi (Varun,
  // 26 Dec 2026: jab tak Forget na karun PIN na poochhe).
  pinVerifiedUsers.delete(userId);
  await SecureStore.deleteItemAsync(`calm.pinBindPending.${userId}`)
    .catch(() => undefined);
  await clearPinRestoreSkipped(userId);
  await setKeyRecoveryNeeded(userId, true);
}

export async function clearKeyRecoveryNeeded(userId: string): Promise<void> {
  await setKeyRecoveryNeeded(userId, false);
}

// Restore skip karne ka nishan (Varun, 26 Dec 2026): user bina
// purana data khole aage badh sakta hai, lekin purana encrypted
// data delete/overwrite kabhi nahi hoga. Nishan rehne par PIN
// page har login par wapas nahi aata; purana data band hi
// dikhta hai jab tak purana PIN ya details se restore na ho.
// Naya Forgot aaye to nishan hat jata hai aur PIN page ek baar
// phir aata hai.
const pinRestoreSkippedKey = (userId: string) =>
  `calm.pinRestoreSkipped.${userId}`;

export async function markPinRestoreSkipped(userId: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(pinRestoreSkippedKey(userId), '1');
  } catch {
    logger.warn('PIN restore skip mark save failed');
  }
}

export async function isPinRestoreSkipped(userId: string): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(pinRestoreSkippedKey(userId))) === '1';
  } catch {
    return false;
  }
}

export async function clearPinRestoreSkipped(userId: string): Promise<void> {
  await SecureStore.deleteItemAsync(pinRestoreSkippedKey(userId))
    .catch(() => undefined);
}

async function setKeyRecoveryNeeded(userId: string, needed: boolean): Promise<void> {
  try {
    if (needed) await SecureStore.setItemAsync(recoveryNeededKey(userId), '1');
    else await SecureStore.deleteItemAsync(recoveryNeededKey(userId));
  } catch {
    logger.warn('Key recovery flag save failed');
  }
}
// Forgot password ke baad naye password se bani key published
// purani key se alag hoti hai. PIN ek baar sahi daalne par asal
// key wapas aati hai, lekin logout par woh phone se hat jati thi
// aur agle login par PIN phir maangta tha (Varun, 24 Dec 2026).
// Isliye PIN verify hone ke baad asal key naye password wali key
// se band karke phone par rakhi jati hai: usi password se login
// par woh khul jati hai, PIN dobara nahi maangta. Ye band copy
// logout par bhi rehti hai kyunki bina sahi password ke woh
// khulti hi nahi; password phir badle to purani band copy naye
// password se nahi khulegi aur PIN ek baar phir aayega.
const passwordWrapKey = (userId: string) => `calm.passwordKeyWrap.${userId}`;
// Login par bani nayi-password wali key, jab tak PIN verify na ho.
// Sirf memory mein hai, logout par saaf ho jati hai.
const pendingPasswordPair = new Map<string, KeyPair>();
// PIN verify ho gaya lekin us pal login wala unlock khatm nahi
// hua tha (PIN page flag se turant aa jata hai, derive peeche
// chalta hai) ya session restore tha jisme password hi nahi
// aaya: tab pending key memory mein hoti hi nahi aur bind chup
// chaap fail ho jata tha, isliye PIN har login par phir aata
// tha (Varun, 24 Dec 2026, OTA ke baad bhi). Ye nishan phone
// par rehta hai: agla unlock asal key ko naye password se band
// kar deta hai. Nishan sirf PIN verify ke baad lagta hai, isliye
// bina PIN daale data kabhi apne aap band nahi hota.
const pinBindPendingKey = (userId: string) => `calm.pinBindPending.${userId}`;

// PIN isi session mein verify ho chuka hai: ye nishan memory
// mein turant lagta hai (disk write ka intezaar nahi), taaki
// peeche chalta login-unlock khatm hote hi PIN page wapas na
// laaye aur Home PIN ke turant baad khule (Varun, 26 Dec
// 2026). Naya Forgot aaye to nishan hat jata hai.
const pinVerifiedUsers = new Set<string>();

export function markPinVerified(userId: string): void {
  pinVerifiedUsers.add(userId);
}

export function isPinVerified(userId: string): boolean {
  return pinVerifiedUsers.has(userId);
}

// PIN verify ho chuka hai, sirf password se band karna bacha
// hai: gate is haalat mein PIN page dobara nahi dikhayega.
export async function isPinBindPending(userId: string): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(pinBindPendingKey(userId))) === '1';
  } catch {
    return false;
  }
}

// Band copy sirf phone par rakhi thi, isliye dusre phone,
// reinstall ya bind pura hone se pehle logout par PIN phir
// maangta tha (Varun, 26 Dec 2026). Ab wahi band copy database
// mein bhi apne aap save hoti hai: woh naye password wali key
// se band hai, database kholne wala use khol nahi sakta, aur
// kisi bhi phone par wahi password se login karte hi woh khul
// jati hai — PIN sirf ek baar, Forget ke baad. Database save
// us pal fail ho (network) to band copy phone par pending
// rehti hai aur peeche ruk-ruk kar save hoti rehti hai;
// pending copy sirf ciphertext hai, logout par bhi rehti hai
// taaki agle login par save pura hokar PIN na maange.
const passwordWrapPendingKey = (userId: string) =>
  `calm.passwordWrapPendingSave.${userId}`;
const passwordWrapSaveRunningFor = new Set<string>();

async function savePasswordWrapToDatabase(
  userId: string,
  wrapped: string,
): Promise<boolean> {
  try {
    const { data, error } = await withNetworkTimeout(
      supabase.rpc('set_password_key_wrap', { p_wrap: wrapped }),
      AUTH_TIMEOUTS.lookupMs,
      'Password key wrap save',
    );
    return !error && data === true;
  } catch {
    return false;
  }
}

function runPendingPasswordWrapSave(userId: string): void {
  if (passwordWrapSaveRunningFor.has(userId)) return;
  passwordWrapSaveRunningFor.add(userId);
  void (async () => {
    let waitMs = 2000;
    try {
      for (;;) {
        const pending = await SecureStore
          .getItemAsync(passwordWrapPendingKey(userId)).catch(() => null);
        if (!pending) return;
        if (await savePasswordWrapToDatabase(userId, pending)) {
          const latest = await SecureStore
            .getItemAsync(passwordWrapPendingKey(userId)).catch(() => null);
          if (latest === pending) {
            await SecureStore.deleteItemAsync(passwordWrapPendingKey(userId))
              .catch(() => undefined);
            return;
          }
          waitMs = 2000;
          continue;
        }
        await new Promise<void>((resolve) => { setTimeout(resolve, waitMs); });
        waitMs = Math.min(waitMs * 2, 60_000);
      }
    } finally {
      passwordWrapSaveRunningFor.delete(userId);
    }
  })();
}

/** App/login par bulao: pending band copy database mein save karo. */
export async function resumePendingPasswordWrapSave(
  userId: string,
): Promise<boolean> {
  const pending = await SecureStore
    .getItemAsync(passwordWrapPendingKey(userId)).catch(() => null);
  if (!pending) return false;
  runPendingPasswordWrapSave(userId);
  return true;
}

async function savePasswordKeyWrap(
  userId: string,
  own: KeyPair,
  passwordPair: KeyPair,
): Promise<boolean> {
  const wrapped = encryptForSelf(bytesToBase64(own.secretKey), passwordPair);
  if (!wrapped) return false;
  try {
    // Pehle phone par pakka rakho (band copy + database pending
    // copy), phir database save peeche chalao: beech mein app
    // band ya logout ho jaye to bhi PIN dobara nahi aayega.
    await SecureStore.setItemAsync(passwordWrapKey(userId), wrapped);
    await SecureStore.setItemAsync(passwordWrapPendingKey(userId), wrapped);
    await SecureStore.deleteItemAsync(pinBindPendingKey(userId));
  } catch {
    logger.warn('Password key wrap save failed');
    return false;
  }
  runPendingPasswordWrapSave(userId);
  return true;
}

/**
 * PIN/details verify ho chuka ho tab bulao: asal key ko is login
 * ke password se band kar do, taaki aage usi password se login
 * par data khule aur PIN har baar na maange.
 */
export async function bindRestoredKeyToPassword(userId: string): Promise<boolean> {
  const pending = pendingPasswordPair.get(userId);
  const own = await getOwnKeyPair(userId);
  if (!own) return false;
  // Restore skip ke baad naya PIN set ho to ye bind galat key ko
  // naye password se band karke purani band copy overwrite kar
  // deta tha aur recovery flag bhi saaf kar deta tha. Band
  // purana data khula na ho to bind bilkul nahi hoga.
  if (await wouldOverwriteOldPrivateData(userId, own)) return false;
  markPinVerified(userId);
  if (!pending) {
    // Password wali key is session mein bani hi nahi (unlock
    // chal raha hai ya session restore hai): nishan laga do,
    // unlock khatm hote hi band copy ban jayegi.
    try {
      await SecureStore.setItemAsync(pinBindPendingKey(userId), '1');
    } catch {
      logger.warn('PIN bind pending save failed');
    }
    // PIN verify ho gaya aur data is phone par khula hai:
    // recovery flag yahin saaf karo. Pehle flag laga rehta
    // tha, isliye app dobara khulte hi PIN page phir aa jata
    // tha, kai baar PIN daalne ke baad bhi (Varun, 26 Dec
    // 2026). Ab PIN sirf agle Forgot par aayega.
    await setKeyRecoveryNeeded(userId, false);
    return false;
  }
  if (bytesToBase64(pending.publicKey) === bytesToBase64(own.publicKey)) {
    pendingPasswordPair.delete(userId);
    await SecureStore.deleteItemAsync(pinBindPendingKey(userId)).catch(() => undefined);
    return true;
  }
  if (!await savePasswordKeyWrap(userId, own, pending)) {
    // PIN verify ho chuka hai, sirf band copy save fail hua:
    // nishan laga kar flag saaf karo, warna PIN page har baar
    // wapas aata tha. Agla unlock band copy bana kar database
    // mein save kar dega, PIN dobara nahi aayega.
    try {
      await SecureStore.setItemAsync(pinBindPendingKey(userId), '1');
    } catch {
      logger.warn('PIN bind pending save failed');
    }
    await setKeyRecoveryNeeded(userId, false);
    return false;
  }
  pendingPasswordPair.delete(userId);
  await setKeyRecoveryNeeded(userId, false);
  return true;
}

/**
 * PIN verify ke turant baad bulao: login wala unlock abhi chal
 * raha ho to uske khatm hone ka intezaar karke bind karo, warna
 * pending key na milne par bind fail ho jata tha aur PIN har
 * login par wapas aata tha.
 */
export async function bindRestoredKeyToPasswordWhenReady(
  userId: string,
): Promise<boolean> {
  const running = unlockInFlight.get(userId);
  if (running) {
    await Promise.race([
      running.catch(() => null),
      new Promise((resolve) => setTimeout(resolve, 60_000)),
    ]);
  }
  return bindRestoredKeyToPassword(userId);
}

async function openPasswordKeyWrap(
  userId: string,
  passwordPair: KeyPair,
  published: string,
): Promise<KeyPair | null> {
  try {
    // Pehle is phone wali band copy, na mile ya na khule to
    // database wali: PIN ek baar kisi phone par verify hua ho
    // to band copy database mein save hai, is phone par wahi
    // password se login karte hi khul jayegi, PIN nahi aayega.
    const local = await SecureStore.getItemAsync(passwordWrapKey(userId))
      ?? await SecureStore.getItemAsync(passwordWrapPendingKey(userId));
    const openedLocal = local
      ? openWrappedSecret(local, passwordPair, published) : null;
    if (openedLocal) return openedLocal;
    const { data, error } = await withNetworkTimeout(
      supabase.rpc('get_password_key_wrap'),
      AUTH_TIMEOUTS.lookupMs,
      'Password key wrap check',
    ).then((r) => r, () => ({ data: null, error: { code: 'network' } }));
    if (error || typeof data !== 'string' || !data) return null;
    const opened = openWrappedSecret(data, passwordPair, published);
    if (opened) {
      // Is phone par bhi rakh lo, agli baar network bina khule.
      await SecureStore.setItemAsync(passwordWrapKey(userId), data)
        .catch(() => undefined);
    }
    return opened;
  } catch {
    return null;
  }
}

function openWrappedSecret(
  wrapped: string,
  passwordPair: KeyPair,
  published: string,
): KeyPair | null {
  try {
    const secretB64 = decryptFrom(
      wrapped,
      bytesToBase64(passwordPair.publicKey),
      passwordPair.secretKey,
    );
    if (!secretB64) return null;
    const secretKey = base64ToBytes(secretB64);
    if (!secretKey || secretKey.length !== 32) return null;
    const restored = (nacl.box.keyPair as unknown as {
      fromSecretKey: (s: Uint8Array) => KeyPair;
    }).fromSecretKey(secretKey);
    const pair = { publicKey: restored.publicKey, secretKey: restored.secretKey };
    // Band copy wahi asal key ho jo profile par published hai,
    // tabhi use karo; warna PIN wala raasta hi chalega.
    if (bytesToBase64(pair.publicKey) !== published) return null;
    return pair;
  } catch {
    return null;
  }
}

const ownCache = new Map<string, KeyPair>();
// Login ke baad key peeche banti hai (Home turant khulta hai).
// Chat usi beech khul jaye to decrypt ko key ka intezaar karna
// hai, warna har message "Private" bankar cache ho jata tha aur
// logout karke wahi password se login karne par bhi asal chat
// nahi dikhti thi. Isliye chalta hua unlock yahan rakha jata hai
// aur decrypt/encrypt uske khatm hone ka intezaar karte hain.
const unlockInFlight = new Map<string, Promise<KeyPair>>();
const unlockSettledListeners = new Set<(userId: string) => void>();
// Logout ke baad purana unlock khatm ho to woh key wapas phone par
// na rakh de: har unlock apni generation leta hai, logout generation
// badha deta hai aur purana kaam bina store/publish kiye ruk jata hai.
const unlockGeneration = new Map<string, number>();
const currentUnlockGeneration = (userId: string) =>
  unlockGeneration.get(userId) ?? 0;

/** Unlock khatm hone par khabar (PIN gate dobara check karta hai). */
export function onPrivateKeyUnlockSettled(
  listener: (userId: string) => void,
): () => void {
  unlockSettledListeners.add(listener);
  return () => { unlockSettledListeners.delete(listener); };
}

export function isPrivateKeyUnlockInFlight(userId: string): boolean {
  return unlockInFlight.has(userId);
}
// Public keys are cached briefly only, and a missing key is never
// cached: the other person may publish theirs a moment later, and
// a cached null would keep private messages locked until restart.
const PUBLIC_KEY_CACHE_TTL_MS = 5 * 60 * 1000;
const publicKeyCache = new Map<string, { key: string; at: number }>();
const cachePublicKey = (userId: string, key: string): void => {
  publicKeyCache.set(userId, { key, at: Date.now() });
};

async function storeKeyPair(
  userId: string,
  pair: KeyPair,
  stillValid?: () => boolean,
): Promise<void> {
  if (stillValid && !stillValid()) return;
  ownCache.set(userId, pair);
  try {
    await SecureStore.setItemAsync(storageKey(userId), JSON.stringify({
      publicKey: bytesToBase64(pair.publicKey),
      secretKey: bytesToBase64(pair.secretKey),
    }));
    // Logout beech me ho gaya ho to abhi rakhi key bhi hata do,
    // warna sign-out ke baad key phone par reh jayegi.
    if (stillValid && !stillValid()) {
      ownCache.delete(userId);
      await SecureStore.deleteItemAsync(storageKey(userId)).catch(() => undefined);
    }
  } catch {
    logger.warn('Private key save failed');
  }
}

/** Publish own public key; one retry, false only if both fail. */
async function publishPublicKey(userId: string, publicKeyB64: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { error } = await withNetworkTimeout(
        supabase.from('profiles')
          .update({ public_key: publicKeyB64 })
          .eq('id', userId),
        AUTH_TIMEOUTS.publishMs,
        'Public key publish',
      );
      if (!error) return true;
      logger.warn('Public key publish failed', error.code ?? 'unknown');
    } catch {
      logger.warn('Public key publish failed', 'network');
    }
  }
  return false;
}

/** Login/signup par bulao: key banao, phone mein rakho, public publish. */
export function unlockPrivateData(
  userId: string,
  email: string,
  password: string,
  options?: {
    requirePublish?: boolean;
    // Bhaari derive se pehle ka intezaar (login par pehla frame,
    // register par profile row). Promise yahin turant register ho
    // jata hai, isliye chat/inbox ko pata rehta hai ki unlock chal
    // raha hai aur woh "Private" cache nahi karte; sirf derive
    // der se shuru hota hai.
    beforeDerive?: () => Promise<void>;
  },
): Promise<KeyPair> {
  const running = unlockInFlight.get(userId);
  if (running) return running;
  const generation = currentUnlockGeneration(userId);
  const work = unlockPrivateDataInner(userId, email, password, options, generation)
    .finally(() => {
      if (unlockInFlight.get(userId) === work) {
        unlockInFlight.delete(userId);
      }
      unlockSettledListeners.forEach((listener) => listener(userId));
    });
  unlockInFlight.set(userId, work);
  return work;
}

async function unlockPrivateDataInner(
  userId: string,
  email: string,
  password: string,
  options: {
    requirePublish?: boolean;
    beforeDerive?: () => Promise<void>;
  } | undefined,
  generation: number,
): Promise<KeyPair> {
  const stale = () => currentUnlockGeneration(userId) !== generation;
  if (options?.beforeDerive) {
    await options.beforeDerive().catch(() => undefined);
  }
  const pair = await deriveKeyPairAsync(email, password);
  // Logout ho chuka hai: key na rakho, na publish karo, na flag lagao.
  if (stale()) return pair;
  // Pichhli baar ki band copy database mein save hona baki ho
  // to peeche save shuru kar do (PIN dobara nahi aayega).
  void resumePendingPasswordWrapSave(userId);
  // Password reset ke baad nayi password se alag key banti hai. Agar
  // is phone par PIN se wapas laayi hui purani key rakhi hai aur woh
  // profile ki public key se milti hai, to use mat badlo, warna
  // purana encrypted data phir band ho jayega.
  const stored = await getOwnKeyPair(userId);
  const profileResult = await withNetworkTimeout(
    supabase.from('profiles').select('public_key').eq('id', userId).maybeSingle(),
    AUTH_TIMEOUTS.publishMs,
    'Public key check',
  ).then((r) => r, () => ({ data: null, error: { code: 'network' } }));
  const profile = profileResult.data;
  const published = typeof profile?.public_key === 'string' && profile.public_key
    ? profile.public_key : null;
  if (stale()) return pair;
  if (profileResult.error && stored) {
    // Published key padh hi nahi paye (network/server). Aisi haalat
    // mein nayi derived key publish karke purani published key
    // overwrite karna purani chat ko hamesha "Private" kar dega,
    // isliye phone par rakhi asal key hi rakho. Agla login phir
    // publish ki koshish karega.
    ownCache.set(userId, stored);
    cachePublicKey(userId, bytesToBase64(stored.publicKey));
    return stored;
  }
  if (stored && published === bytesToBase64(stored.publicKey)
      && bytesToBase64(stored.publicKey) !== bytesToBase64(pair.publicKey)) {
    // PIN se wapas laayi purani key hi asal key hai, use mat badlo.
    ownCache.set(userId, stored);
    cachePublicKey(userId, bytesToBase64(stored.publicKey));
    // PIN pehle hi verify ho chuka hai aur bind sirf pending key
    // na milne se ruka tha (nishan laga hai): asal key ko abhi
    // naye password se band kar do, PIN dobara nahi aayega.
    const bindPending = await SecureStore
      .getItemAsync(pinBindPendingKey(userId)).catch(() => null);
    // PIN pehle verify ho chuka hai (recovery flag saaf hai) aur
    // asal key database wali key se milti hai: naye password se
    // band copy database mein set kar do, PIN har login par na
    // aaye (Varun, 29 Dec 2026). Flag laga ho matlab password
    // change/forgot ke baad PIN ek baar aana hai, tab auto-bind
    // nahi hoga.
    const recoveryNeeded = await getKeyRecoveryNeeded(userId);
    if ((bindPending === '1' || isPinVerified(userId) || !recoveryNeeded)
      && !stale()
      && await savePasswordKeyWrap(userId, stored, pair)) {
      await setKeyRecoveryNeeded(userId, false);
      pendingPasswordPair.delete(userId);
      return stored;
    }
    // Naye password wali key yaad rakho: PIN verify hote hi gate
    // asal key ko is password se band kar dega.
    pendingPasswordPair.set(userId, pair);
    // Recovery flag yahan saaf mat karo: password reset ke baad
    // login par PIN page ek baar aana hai, sahi PIN daalne par
    // hi flag hatega.
    return stored;
  }
  if (published && published !== bytesToBase64(pair.publicKey)) {
    // PIN pehle verify ho chuka hai aur asal key is password se
    // band rakhi hai to woh yahin khul jayegi: PIN har login par
    // nahi maangega, data seedha aayega.
    const bound = await openPasswordKeyWrap(userId, pair, published);
    if (bound && !stale()) {
      await setKeyRecoveryNeeded(userId, false);
      await storeKeyPair(userId, bound, () => !stale());
      cachePublicKey(userId, bytesToBase64(bound.publicKey));
      pendingPasswordPair.delete(userId);
      await SecureStore.deleteItemAsync(pinBindPendingKey(userId)).catch(() => undefined);
      return bound;
    }
    // Race: unlock chalte-chalte user ne PIN daal diya aur
    // asal key phone par aa gayi. Stored dobara padho: woh
    // published se milti ho to PIN ho chuka hai, flag mat
    // lagao, asal key ko is password se band karke aage badho.
    // Pehle yahin flag dobara lag jata tha aur PIN page har
    // baar wapas aata tha (Varun, 26 Dec 2026).
    const restoredNow = await getOwnKeyPair(userId);
    if (restoredNow && !stale()
      && bytesToBase64(restoredNow.publicKey) === published) {
      await savePasswordKeyWrap(userId, restoredNow, pair);
      await setKeyRecoveryNeeded(userId, false);
      ownCache.set(userId, restoredNow);
      cachePublicKey(userId, published);
      pendingPasswordPair.delete(userId);
      return restoredNow;
    }
    // Published key kisi aur (purani) password/PIN ki hai. Use
    // overwrite karna purana encrypted data kho dega, isliye yahan
    // ruk jao: nayi key publish/store nahi hogi, app recovery PIN
    // ya PIN-forgot raasta dikhayega. Rows waise ke waise rehte hain.
    ownCache.delete(userId);
    pendingPasswordPair.set(userId, pair);
    if (!stale()) await setKeyRecoveryNeeded(userId, true);
    return pair;
  }
  if (stale()) return pair;
  await setKeyRecoveryNeeded(userId, false);
  await SecureStore.deleteItemAsync(pinBindPendingKey(userId)).catch(() => undefined);
  await storeKeyPair(userId, pair, () => !stale());
  if (stale()) return pair;
  cachePublicKey(userId, bytesToBase64(pair.publicKey));
  const didPublish = await publishPublicKey(userId, bytesToBase64(pair.publicKey));
  if (!didPublish && options?.requirePublish) {
    // Callers that must not proceed on an unpublished key (password
    // change re-encryption) get a clear failure; login does not,
    // because the account is already signed in and the next login
    // retries the publish.
    throw new Error('Public key could not be published');
  }
  return pair;
}

/**
 * Logout / account deletion: forget this account's private key on
 * the device (SecureStore + memory) and every cached public key.
 */
export async function clearPrivateDataKeys(
  userId: string,
  // Skip ke baad set kiya naya PIN purani band copy ko overwrite
  // kiye bina phone par intezaar karta hai: aam logout par woh
  // rakho, warna naya PIN bhool jayega aur purana data khulne
  // par woh PIN kabhi band hi nahi hoga. Delete/block par
  // caller false bhejta hai aur PIN bhi saaf ho jata hai.
  keepPendingPin = false,
): Promise<void> {
  // PIN verify ho chuka ho lekin band copy database mein save
  // hona baki ho, to logout se pehle woh save pakka karo:
  // warna asal key phone se hat jati thi aur agle login par
  // dusre phone ki tarah PIN phir maangta tha (Varun, 26 Dec
  // 2026). Unlock abhi chal raha ho to uske khatm hone ka
  // bandha intezaar, sirf isi haalat mein.
  try {
    const bindPending = await SecureStore
      .getItemAsync(pinBindPendingKey(userId)).catch(() => null);
    if (isPinVerified(userId) || bindPending === '1') {
      const running = unlockInFlight.get(userId);
      if (running && !pendingPasswordPair.has(userId)) {
        await Promise.race([
          running.catch(() => null),
          new Promise((resolve) => setTimeout(resolve, 15_000)),
        ]);
      }
      const pending = pendingPasswordPair.get(userId);
      const own = await getOwnKeyPair(userId);
      if (pending && own
        && bytesToBase64(pending.publicKey) !== bytesToBase64(own.publicKey)) {
        await savePasswordKeyWrap(userId, own, pending);
      }
    }
  } catch {
    logger.warn('PIN bind before logout failed');
  }
  pinVerifiedUsers.delete(userId);
  // Chal raha unlock bekaar kar do: woh khatm hokar key/flag wapas
  // nahi rakhega. Recovery flag bhi saaf — agla login published key
  // se mismatch dekh kar flag dobara laga dega agar zaroorat ho.
  unlockGeneration.set(userId, currentUnlockGeneration(userId) + 1);
  unlockInFlight.delete(userId);
  pendingPasswordPair.delete(userId);
  ownCache.delete(userId);
  publicKeyCache.clear();
  try {
    await SecureStore.deleteItemAsync(storageKey(userId));
    await SecureStore.deleteItemAsync(recoveryNeededKey(userId));
    // Database mein save hone ka intezaar karta PIN bhi phone
    // se hatao (lib/recoveryPin.ts wali copy), warna logout ke
    // baad bhi woh is phone par pada rahega.
    if (!keepPendingPin) {
      await SecureStore.deleteItemAsync(`calm.pinPendingSave.${userId}`);
    }
  } catch {
    logger.warn('Private key delete failed');
  }
}

/** Is phone par unlock ki hui apni key. Na ho to null (re-login chahiye). */
export async function getOwnKeyPair(userId: string): Promise<KeyPair | null> {
  const cached = ownCache.get(userId);
  if (cached) return cached;
  try {
    const stored = await SecureStore.getItemAsync(storageKey(userId));
    if (!stored) return null;
    const parsed = JSON.parse(stored) as { publicKey?: string; secretKey?: string };
    const publicKey = parsed.publicKey ? base64ToBytes(parsed.publicKey) : null;
    const secretKey = parsed.secretKey ? base64ToBytes(parsed.secretKey) : null;
    if (publicKey?.length === 32 && secretKey?.length === 32) {
      // A stored pair whose halves do not match (corrupt or tampered
      // storage) would encrypt to a key nobody can open with; reject
      // it and clear it so the next login stores a fresh pair.
      const derived = (nacl.box.keyPair as unknown as {
        fromSecretKey: (s: Uint8Array) => KeyPair;
      }).fromSecretKey(secretKey);
      const matches = derived.publicKey.length === publicKey.length
        && derived.publicKey.every((byte, i) => byte === publicKey[i]);
      if (!matches) {
        logger.warn('Stored private key pair did not match; clearing it');
        try { await SecureStore.deleteItemAsync(storageKey(userId)); } catch { /* re-login rewrites it */ }
        return null;
      }
      const pair = { publicKey, secretKey };
      ownCache.set(userId, pair);
      return pair;
    }
  } catch {
    logger.warn('Private key read failed');
  }
  return null;
}

/**
 * Apni key, aur login wala unlock chal raha ho to uska intezaar
 * karke. Logout par key phone se hat jati hai; wahi password se
 * dobara login par wahi key peeche banti hai. Chat pehle khul
 * jaye to yahi intezaar asal message dikhata hai, "Private" nahi.
 * Intezaar bandha hua hai: unlock atak jaye to chat hamesha ke
 * liye nahi rukti, agli refresh par phir try hota hai.
 */
export async function waitForOwnKeyPair(
  userId: string,
): Promise<KeyPair | null> {
  const own = await getOwnKeyPair(userId);
  if (own) return own;
  const running = unlockInFlight.get(userId);
  if (!running) return null;
  await Promise.race([
    running.catch(() => null),
    new Promise((resolve) => setTimeout(resolve, 30_000)),
  ]);
  return getOwnKeyPair(userId);
}

// In-flight dedupe: parallel callers for the same user (a screen
// decrypting many rows at once) share one query instead of each
// firing their own.
const publicKeyInFlight = new Map<string, Promise<string | null>>();

export function fetchPublicKey(userId: string): Promise<string | null> {
  const cached = publicKeyCache.get(userId);
  if (cached && Date.now() - cached.at < PUBLIC_KEY_CACHE_TTL_MS) {
    return Promise.resolve(cached.key);
  }
  const inFlight = publicKeyInFlight.get(userId);
  if (inFlight) return inFlight;
  const request = fetchPublicKeyUncached(userId).finally(() => {
    if (publicKeyInFlight.get(userId) === request) {
      publicKeyInFlight.delete(userId);
    }
  });
  publicKeyInFlight.set(userId, request);
  return request;
}

/** Cache chhod kar taaza public key (purani cached key se na khule tab). */
export async function fetchPublicKeyFresh(
  userId: string,
): Promise<string | null> {
  publicKeyCache.delete(userId);
  return fetchPublicKey(userId);
}

async function queryPublicKey(
  table: 'public_profiles' | 'profiles',
  userId: string,
): Promise<{ key: string | null; failed: boolean }> {
  try {
    const { data, error } = await supabase
      .from(table).select('public_key').eq('id', userId).maybeSingle();
    if (error) return { key: null, failed: true };
    const key = typeof data?.public_key === 'string' && data.public_key
      ? data.public_key : null;
    return { key, failed: false };
  } catch {
    return { key: null, failed: true };
  }
}

async function fetchPublicKeyUncached(userId: string): Promise<string | null> {
  // Ek jhatke ki network dikkat par key "nahi hai" maan lene se
  // message apni key se band ho jata tha aur dusre ko "Private"
  // dikhta tha. Error par bandhi hui retry karo; saaf jawab
  // "key nahi hai" aaye to turant ruk jao, bhejna late na ho.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // public_profiles view first: profiles SELECT is own-or-admin
    // only (20 Dec 2026), the view carries public_key for everyone.
    const view = await queryPublicKey('public_profiles', userId);
    if (view.key) {
      cachePublicKey(userId, view.key);
      return view.key;
    }
    if (!view.failed) return null;
    const profiles = await queryPublicKey('profiles', userId);
    if (profiles.key) {
      cachePublicKey(userId, profiles.key);
      return profiles.key;
    }
    if (attempt < 2) {
      await new Promise((resolve) =>
        setTimeout(resolve, attempt === 0 ? 200 : 500));
    }
  }
  logger.warn('Public key fetch failed after retries');
  return null;
}

export class PrivateDataLockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrivateDataLockedError';
  }
}

/**
 * Ye key purane band data ki asal key hai ya nahi, pakka check.
 * True matlab is key se band/overwrite karna purana encrypted
 * data kho dega: PIN wrap, dusri band copy aur nayi private
 * save, teeno is par rukte hain. Recovery flag laga ho to
 * published key se pakka milna zaroori hai (network fail par
 * bhi roko); flag na ho to sirf pakka alag published key rokti
 * hai, taaki register par pehla PIN set na ruke.
 */
export async function wouldOverwriteOldPrivateData(
  userId: string,
  pair: KeyPair,
): Promise<boolean> {
  // Taaza published key: cache me apni hi key padi ho to galat
  // key bhi sahi lag sakti thi, isliye cache chhod kar check.
  const published = await fetchPublicKeyFresh(userId).catch(() => null);
  if (published) return published !== bytesToBase64(pair.publicKey);
  return getKeyRecoveryNeeded(userId);
}

/**
 * Dusre user ke liye encrypt (message, booking reason). Plain kabhi
 * nahi bhejte: apni key na ho ya dusre ki public key na mile to
 * error, taaki database mein plain text ja hi na sake.
 */
export async function encryptForUser(
  currentUserId: string,
  otherUserId: string,
  plainText: string,
): Promise<string> {
  const own = await waitForOwnKeyPair(currentUserId);
  if (!own) {
    throw new PrivateDataLockedError(
      'Please sign out and sign in again to unlock private messages.',
    );
  }
  // Purana data band hai (restore skip / Forgot ke baad) aur is
  // phone ki key purani published key se pakki nahi milti, to
  // nayi private cheez galat key se band karke purani row par
  // likhna purana data hamesha ke liye kho dega. Aisi haalat
  // mein save roko, purana data waisa hi rakho: pehle purana
  // PIN ya details se restore karo, phir naya save hoga.
  if (await wouldOverwriteOldPrivateData(currentUserId, own)) {
    throw new PrivateDataLockedError(
      'Your old private data is locked and safe. Restore it with your Security PIN before saving new private data.',
    );
  }
  let otherPublic = otherUserId === currentUserId
    ? bytesToBase64(own.publicKey)
    : await fetchPublicKey(otherUserId);
  if (!otherPublic && otherUserId !== currentUserId) {
    // Dusra abhi-abhi updated app kholkar key publish kar chuka
    // ho to ek taaza koshish se message seedha usi ki key se
    // band hoga, "Private" wala rasta hi nahi aayega.
    otherPublic = await fetchPublicKeyFresh(otherUserId);
  }
  // Dusre ki key abhi nahi hai (updated app khola hi nahi) to
  // message rokna galat hai: apni key se band karke bhej do,
  // database mein plain phir bhi nahi jata. Dusra updated app
  // kholega to uski key banegi aur bhejne wale ka app chat khulte
  // hi ye message uski key se dobara band kar dega, tab use khulega.
  const cipher = encryptFor(
    plainText, otherPublic ?? bytesToBase64(own.publicKey), own.secretKey);
  if (!cipher) throw new PrivateDataLockedError('Message could not be locked. Please try again.');
  return cipher;
}

/** Apne liye encrypt (journal, gratitude). */
export async function encryptForSelfUser(
  currentUserId: string,
  plainText: string,
): Promise<string> {
  return encryptForUser(currentUserId, currentUserId, plainText);
}

/**
 * Dusre user ke saath wala text kholo. Purana plain waisa hi dikhta
 * hai (migration tak). Ciphertext na khule to lock wala text —
 * ciphertext kabhi screen par nahi.
 */
export async function decryptWithUser(
  currentUserId: string,
  otherUserId: string,
  value: string | null | undefined,
): Promise<string> {
  if (!value) return '';
  if (!isEncrypted(value)) return value;
  const own = await waitForOwnKeyPair(currentUserId);
  if (!own) return LOCKED_TEXT;
  const otherPublic = otherUserId === currentUserId
    ? bytesToBase64(own.publicKey)
    : await fetchPublicKey(otherUserId);
  if (otherPublic) {
    const opened = decryptFrom(value, otherPublic, own.secretKey);
    if (opened !== null && opened !== undefined) return opened;
    // Dusre ne password/PIN se key wapas laayi ho to phone par
    // rakhi purani cached public key se message nahi khulega.
    // Taaza key laakar ek baar phir try karo, warna sahi chat bhi
    // "Private" dikhti rehti hai.
    if (otherUserId !== currentUserId) {
      const fresh = await fetchPublicKeyFresh(otherUserId);
      if (fresh && fresh !== otherPublic) {
        const reopened = decryptFrom(value, fresh, own.secretKey);
        if (reopened !== null && reopened !== undefined) return reopened;
      }
    }
  }
  // Mera bheja message jo dusre ki key na hone par meri key se
  // band hua tha, woh mujhe yahan khulna chahiye.
  const ownOpened = decryptFrom(
    value, bytesToBase64(own.publicKey), own.secretKey);
  if (ownOpened !== null && ownOpened !== undefined) return ownOpened;
  if (!otherPublic && otherUserId !== currentUserId) {
    // Key pehli koshish mein nahi mili thi (network ya dusra
    // abhi key publish kar raha tha): taaza key laakar ek baar
    // aur kholo, warna sahi message "Private" dikhta rahega.
    const fresh = await fetchPublicKeyFresh(otherUserId);
    if (fresh) {
      const reopened = decryptFrom(value, fresh, own.secretKey);
      if (reopened !== null && reopened !== undefined) return reopened;
    }
  }
  return LOCKED_TEXT;
}

export async function decryptForSelfUser(
  currentUserId: string,
  value: string | null | undefined,
): Promise<string> {
  return decryptWithUser(currentUserId, currentUserId, value);
}

interface MessageLike {
  id?: string;
  sender_id: string;
  receiver_id: string;
  message: string;
}

/** Message rows ko display ke liye decrypt karo (plain purane bhi). */
export async function decryptMessageRows<T extends MessageLike>(
  rows: readonly T[],
  currentUserId: string,
): Promise<T[]> {
  return Promise.all(rows.map(async (row) => {
    const otherId = row.sender_id === currentUserId ? row.receiver_id : row.sender_id;
    return { ...row, message: await decryptWithUser(currentUserId, otherId, row.message) };
  }));
}

/**
 * Purane plain messages jo maine bheje the, unhe encrypt karke
 * database mein badal do. Dusre ke bheje plain uske login/chat par
 * usi ke haath encrypt honge.
 */
// Jo row recipient ko padhni pakki ho gayi, use har poll par
// dobara check karke phone garam na karo. Row badle (naya
// cipher) to check apne aap phir hoga.
const recipientReadableCheckedAt = new Map<string, number>();
const RECIPIENT_CHECK_TTL_MS = 5 * 60 * 1000;

export async function migratePlainSentMessages(
  rows: readonly MessageLike[],
  currentUserId: string,
): Promise<number> {
  let migrated = 0;
  const own = await waitForOwnKeyPair(currentUserId);
  if (!own) return 0;
  // Har recipient ki taaza key ek hi baar: woh abhi updated app
  // kholkar key publish kar chuka ho to purani cached "key
  // nahi" wali haalat par message "Private" na atka rahe.
  const receiverKeys = new Map<string, Promise<string | null>>();
  const receiverKeyFor = (receiverId: string) => {
    let pending = receiverKeys.get(receiverId);
    if (!pending) {
      pending = fetchPublicKeyFresh(receiverId);
      receiverKeys.set(receiverId, pending);
    }
    return pending;
  };
  for (const row of rows) {
    if (!row.id || row.sender_id !== currentUserId || !row.message) continue;
    const checkKey = `${currentUserId}:${row.id}:${row.message}`;
    const checkedAt = recipientReadableCheckedAt.get(checkKey);
    if (checkedAt && Date.now() - checkedAt < RECIPIENT_CHECK_TTL_MS) continue;
    try {
      let plain = row.message;
      if (isEncrypted(row.message)) {
        // Dusre ki key ab aa gayi ho aur message meri key se band
        // ho to uski key se dobara band karo, taaki use khule.
        const receiverKey = await receiverKeyFor(row.receiver_id);
        if (!receiverKey) continue;
        if (decryptFrom(row.message, receiverKey, own.secretKey) !== null) {
          if (recipientReadableCheckedAt.size > 2000) {
            recipientReadableCheckedAt.clear();
          }
          recipientReadableCheckedAt.set(checkKey, Date.now());
          continue;
        }
        const opened = decryptFrom(
          row.message, bytesToBase64(own.publicKey), own.secretKey);
        if (opened === null) {
          // Na recipient ki nayi key se khula, na meri key se:
          // ye kisi purani key se band hai aur asal text mere
          // paas bhi nahi hai. Row ko haath mat lagao.
          if (recipientReadableCheckedAt.size > 2000) {
            recipientReadableCheckedAt.clear();
          }
          recipientReadableCheckedAt.set(checkKey, Date.now());
          continue;
        }
        plain = opened;
      }
      const cipher = await encryptForUser(currentUserId, row.receiver_id, plain);
      // Sirf wahi purani row badlo jo padhi thi: beech mein
      // dusre phone ne use badal diya ho to us par purana text
      // dobara na chadh jaye. Row confirm karke hi gino.
      const { data: updated, error } = await supabase.from('messages')
        .update({ message: cipher })
        .eq('id', row.id)
        .eq('sender_id', currentUserId)
        .eq('message', row.message)
        .select('id');
      if (!error && updated?.length) migrated += 1;
    } catch {
      // Dusre ki key abhi nahi hai; agle login/chat par phir try hoga.
    }
  }
  return migrated;
}

/**
 * Mere purane booking reasons plain hain to provider ki key se
 * encrypt karke badal do. Login ke baad ek baar chalana kaafi hai.
 */
export async function migratePlainBookingReasons(studentId: string): Promise<number> {
  let migrated = 0;
  try {
    const { data, error } = await supabase.from('book_request')
      .select('id, expert_id, notes, reason')
      .eq('student_id', studentId).limit(200);
    if (error || !data) return 0;
    const own = await waitForOwnKeyPair(studentId);
    if (!own) return 0;
    const providerKeys = new Map<string, Promise<string | null>>();
    for (const row of data as Record<string, unknown>[]) {
      let plain = typeof row.reason === 'string' && row.reason
        ? row.reason
        : (typeof row.notes === 'string' ? row.notes : '');
      const providerId = typeof row.expert_id === 'string' ? row.expert_id : '';
      if (!plain || !providerId || !row.id) continue;
      try {
        if (isEncrypted(plain)) {
          let pending = providerKeys.get(providerId);
          if (!pending) {
            pending = fetchPublicKeyFresh(providerId);
            providerKeys.set(providerId, pending);
          }
          const providerKey = await pending;
          if (!providerKey) continue;
          if (decryptFrom(plain, providerKey, own.secretKey) !== null) continue;
          const opened = decryptFrom(
            plain, bytesToBase64(own.publicKey), own.secretKey);
          if (opened === null) continue;
          plain = opened;
        }
        const cipher = await encryptForUser(studentId, providerId, plain);
        const { data: updated, error: updateError } = await supabase
          .from('book_request')
          .update({ notes: cipher, reason: cipher })
          .eq('id', row.id).eq('student_id', studentId)
          .select('id');
        if (!updateError && updated?.length) migrated += 1;
      } catch {
        // Provider ki key abhi nahi; agle login par phir try.
      }
    }
  } catch {
    logger.warn('Booking reason migration failed');
  }
  return migrated;
}

export { isEncrypted };

/**
 * Password change par purana encrypted data nayi key se dobara
 * encrypt karo, warna woh hamesha ke liye band ho jayega. Auth
 * password badalne ke baad bulao; purana password yahan sirf purani
 * key banane ke kaam aata hai.
 */
export async function reencryptPrivateDataForNewPassword(
  userId: string,
  email: string,
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  // Password change ke baad agle login par Security PIN ek baar
  // aayega, sahi PIN par nayi password wali key database mein
  // set ho jayegi (Varun, 29 Dec 2026). Uske baad same password
  // se login par PIN nahi aayega.
  await markKeyRecoveryNeeded(userId);
  // Async derivation: the sync version froze the UI for seconds on
  // old phones while the password change looked stuck.
  const oldPair = await deriveKeyPairAsync(email, oldPassword);
  await storeKeyPair(userId, oldPair);
  cachePublicKey(userId, bytesToBase64(oldPair.publicKey));

  // Page through every row instead of a silent limit: rows past a
  // cap would stay on the old key and lock forever. Any select
  // error aborts before anything is written, so a failure here is
  // never a silent partial migration.
  const PAGE = 500;
  const MAX_PAGES = 40;
  type Row = Record<string, unknown>;
  const fetchAll = async (
    build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string } | null }>,
    label: string,
  ): Promise<Row[]> => {
    const rows: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const { data, error } = await build(page * PAGE, page * PAGE + PAGE - 1);
      if (error) {
        logger.warn(`Re-encrypt load failed (${label})`, error.code ?? 'unknown');
        throw new Error(`Private data could not be loaded for re-encryption (${label})`);
      }
      const batch = (data ?? []) as Row[];
      rows.push(...batch);
      if (batch.length < PAGE) return rows;
    }
    throw new Error(`Too much private data to re-encrypt safely (${label})`);
  };

  const [journalRows, gratitudeRows, messageRows, bookingRows] = await Promise.all([
    fetchAll((from, to) => supabase.from('journal_entries')
      .select('entry_date, text, content, updated_at')
      .eq('user_id', userId).order('entry_date').range(from, to), 'journal'),
    fetchAll((from, to) => supabase.from('gratitude_entries')
      .select('entry_date, items, updated_at')
      .eq('user_id', userId).order('entry_date').range(from, to), 'gratitude'),
    fetchAll((from, to) => supabase.from('messages')
      .select('id, sender_id, receiver_id, message')
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .order('id').range(from, to), 'messages'),
    fetchAll((from, to) => supabase.from('book_request')
      .select('id, student_id, expert_id, notes, reason')
      .or(`student_id.eq.${userId},expert_id.eq.${userId}`)
      .order('id').range(from, to), 'bookings'),
  ]);

  const plainJournal = await Promise.all(journalRows.map(async (row) => ({
    entry_date: row.entry_date as string,
    updated_at: row.updated_at as string,
    text: await decryptForSelfUser(userId, String(row.text ?? row.content ?? '')),
  })));
  const plainGratitude = await Promise.all(gratitudeRows.map(async (row) => ({
    entry_date: row.entry_date as string,
    updated_at: row.updated_at as string,
    items: await Promise.all(((row.items as string[]) ?? [])
      .map((item) => decryptForSelfUser(userId, item))),
  })));
  const plainMessages = await decryptMessageRows(
    messageRows as unknown as MessageLike[], userId,
  );
  const plainBookings = await Promise.all(bookingRows.map(async (row) => {
    const otherId = row.student_id === userId
      ? String(row.expert_id ?? '') : String(row.student_id ?? '');
    return {
      id: row.id,
      otherId,
      text: await decryptWithUser(userId, otherId, String(row.reason ?? row.notes ?? '')),
    };
  }));

  // Nayi key unlock + publish, phir sab dobara encrypt karke save.
  // Publish must succeed first, or other people would keep
  // encrypting to the old key this device no longer holds.
  await unlockPrivateData(userId, email, newPassword, { requirePublish: true });

  // Every row is attempted; rows that cannot move (locked under the
  // old password, missing other key, write error) keep their server
  // ciphertext untouched and are counted. Any count above zero
  // throws at the end so the caller warns instead of claiming a
  // clean success over a partial migration.
  let failures = 0;
  const noteFailure = (label: string, code?: string) => {
    failures += 1;
    logger.warn(`Re-encrypt row failed (${label})`, code ?? 'locked');
  };

  for (const entry of plainJournal) {
    if (!entry.text) continue;
    if (isLockedText(entry.text)) { noteFailure('journal'); continue; }
    try {
      const cipher = await encryptForSelfUser(userId, entry.text);
      const { error } = await supabase.from('journal_entries')
        .upsert([{
          user_id: userId, entry_date: entry.entry_date,
          text: cipher, content: cipher, updated_at: entry.updated_at,
        }], { onConflict: 'user_id,entry_date' });
      if (error) noteFailure('journal', error.code);
    } catch {
      noteFailure('journal', 'encrypt');
    }
  }
  for (const entry of plainGratitude) {
    if (!entry.items.some((item) => item.trim())) continue;
    // A locked item must never be filtered out and the rest saved:
    // that would delete the locked item from the server row. Skip
    // the whole entry and report it instead.
    if (entry.items.some((item) => isLockedText(item))) {
      noteFailure('gratitude');
      continue;
    }
    try {
      const items = await Promise.all(entry.items
        .filter((item) => item.trim())
        .map((item) => encryptForSelfUser(userId, item)));
      const { error } = await supabase.from('gratitude_entries')
        .upsert([{
          user_id: userId, entry_date: entry.entry_date,
          items, updated_at: entry.updated_at,
        }], { onConflict: 'user_id,entry_date' });
      if (error) noteFailure('gratitude', error.code);
    } catch {
      noteFailure('gratitude', 'encrypt');
    }
  }
  for (const row of plainMessages) {
    if (!row.message) continue;
    if (!row.id || isLockedText(row.message)) { noteFailure('messages'); continue; }
    const otherId = row.sender_id === userId ? row.receiver_id : row.sender_id;
    try {
      const cipher = await encryptForUser(userId, otherId, row.message);
      const { error } = await supabase.from('messages')
        .update({ message: cipher }).eq('id', row.id);
      if (error) noteFailure('messages', error.code);
    } catch {
      // Dusre ki key na mile to woh row purani key par hi rahegi,
      // aur upar wala throw caller ko bata dega.
      noteFailure('messages', 'encrypt');
    }
  }
  for (const row of plainBookings) {
    if (!row.text) continue;
    if (!row.id || isLockedText(row.text) || !row.otherId) {
      noteFailure('bookings');
      continue;
    }
    try {
      const cipher = await encryptForUser(userId, row.otherId, row.text);
      const { error } = await supabase.from('book_request')
        .update({ notes: cipher, reason: cipher }).eq('id', row.id);
      if (error) noteFailure('bookings', error.code);
    } catch {
      noteFailure('bookings', 'encrypt');
    }
  }

  if (failures > 0) {
    throw new Error(
      `Some private data (${failures} item${failures === 1 ? '' : 's'}) could not be re-encrypted for the new password`,
    );
  }
}

/** Booking rows ke notes/reason display ke liye decrypt karo. */
export async function decryptBookingRows<T extends Record<string, unknown>>(
  rows: readonly T[],
  currentUserId: string,
): Promise<T[]> {
  return Promise.all(rows.map(async (row) => {
    const studentId = typeof row.student_id === 'string' ? row.student_id : '';
    const expertId = typeof row.expert_id === 'string' ? row.expert_id : '';
    const otherId = studentId === currentUserId ? expertId : studentId;
    const notes = typeof row.notes === 'string'
      ? await decryptWithUser(currentUserId, otherId, row.notes) : row.notes;
    const reason = typeof row.reason === 'string'
      ? await decryptWithUser(currentUserId, otherId, row.reason) : row.reason;
    return { ...row, notes, reason };
  }));
}

/** PIN se wapas laayi key rakho aur wahi public key publish karo. */
export async function storeRestoredKeyPair(
  userId: string,
  pair: KeyPair,
): Promise<void> {
  // Key save aur recovery-flag hatana alag-alag phone storage
  // par hain: saath-saath karo, PIN ke baad Home ek ke baad
  // ek dono ka intezaar na kare.
  await Promise.all([
    storeKeyPair(userId, pair),
    setKeyRecoveryNeeded(userId, false),
    clearPinRestoreSkipped(userId),
  ]);
  cachePublicKey(userId, bytesToBase64(pair.publicKey));
  // Public key publish peeche chalta rahega: key phone par aa
  // gayi hai, data khul gaya hai, user ko network ke liye
  // PIN page par rokna sahi nahi. Publish na ho to agla login
  // phir try karta hai.
  void publishPublicKey(userId, bytesToBase64(pair.publicKey));
}

/**
 * Restore skip karne par purana data surakshit rakho (Varun,
 * 26 Dec 2026): pehle yahan journal, gratitude aur mood server
 * se delete hote the aur nayi key publish ho jati thi, purana
 * data hamesha ke liye chala jata tha. Rule ab pakka hai: data
 * delete kabhi nahi. Skip par kuch delete nahi hota, nayi key
 * publish nahi hoti, purani band copy bhi waisi hi rehti hai.
 * Purana data purana PIN ya details restore kiye bina nahi
 * khulega, lekin safe rahega. Naya PIN set ho to woh purani
 * band copy ko tab tak overwrite nahi karega jab tak purana
 * data khul na jaye (wouldOverwriteOldPrivateData).
 */
export async function keepOldPrivateDataAfterSkip(
  userId: string,
): Promise<boolean> {
  await markPinRestoreSkipped(userId);
  return true;
}

// Purana naam sirf purane caller/test ke liye hai; kaam ab
// delete wala bilkul nahi hai, upar wala surakshit rasta hi hai.
export async function startFreshPrivateData(userId: string): Promise<boolean> {
  return keepOldPrivateDataAfterSkip(userId);
}

/** Is phone ki key published key se milti hai ya nahi (data khula hai?). */
export async function ownKeyMatchesPublished(userId: string): Promise<boolean> {
  const own = await getOwnKeyPair(userId);
  if (!own) return false;
  // Network atak jaye to ye check PIN page ko der tak rokta
  // tha. Time par jawab na mile to data khula mano: asal
  // band haalat local recovery flag se pehle hi pakdi jati hai.
  const { data } = await withNetworkTimeout(
    supabase.from('profiles').select('public_key').eq('id', userId).maybeSingle(),
    4000, 'Public key check',
  ).then((r) => r, () => ({ data: null }));
  if (!data?.public_key) return true;
  return data.public_key === bytesToBase64(own.publicKey);
}
