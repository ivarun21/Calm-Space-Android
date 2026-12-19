// Har user ka apna keypair. Private key sirf phone ke SecureStore
// mein rehti hai, database mein kabhi nahi jati. Public key profiles
// table mein publish hoti hai taaki dusra user message encrypt kar
// sake (column migration ke baad; usse pehle publish chup-chaap
// fail hota hai aur app plain mode mein chalta rehta hai).
//
// Dhyaan: phone badalne par private key saath nahi jati. Naya phone
// naya keypair banayega aur purane encrypted journal/messages us
// phone par nahi khulenge. Key backup/recovery alag step hai.

import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { logger } from './logger';
import {
  base64ToBytes,
  bytesToBase64,
  generateKeyPair,
  setPrivateDataRandomSource,
  type KeyPair,
} from './privateDataCrypto';
import { supabase } from './supabase';

setPrivateDataRandomSource((length) => Crypto.getRandomBytes(length));

const keyStorageKey = (userId: string) => `calm.privateKey.${userId}`;

const cache = new Map<string, KeyPair>();

export async function getOrCreateKeyPair(userId: string): Promise<KeyPair> {
  const cached = cache.get(userId);
  if (cached) return cached;
  try {
    const stored = await SecureStore.getItemAsync(keyStorageKey(userId));
    if (stored) {
      const parsed = JSON.parse(stored) as { publicKey?: string; secretKey?: string };
      const publicKey = parsed.publicKey ? base64ToBytes(parsed.publicKey) : null;
      const secretKey = parsed.secretKey ? base64ToBytes(parsed.secretKey) : null;
      if (publicKey?.length === 32 && secretKey?.length === 32) {
        const pair = { publicKey, secretKey };
        cache.set(userId, pair);
        return pair;
      }
    }
  } catch {
    logger.warn('Private key read failed; creating a new one');
  }
  const pair = generateKeyPair();
  cache.set(userId, pair);
  try {
    await SecureStore.setItemAsync(keyStorageKey(userId), JSON.stringify({
      publicKey: bytesToBase64(pair.publicKey),
      secretKey: bytesToBase64(pair.secretKey),
    }));
  } catch {
    logger.warn('Private key save failed');
  }
  return pair;
}

/** Public key profile mein daalo. Column na ho to chup raho. */
export async function publishPublicKey(userId: string): Promise<boolean> {
  try {
    const pair = await getOrCreateKeyPair(userId);
    const { error } = await supabase
      .from('profiles')
      .update({ public_key: bytesToBase64(pair.publicKey) })
      .eq('id', userId);
    return !error;
  } catch {
    return false;
  }
}

/** Dusre user ki public key. Na mile to null (plain mode). */
export async function fetchPublicKey(userId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('public_key')
      .eq('id', userId)
      .maybeSingle();
    if (error) return null;
    const key = (data as { public_key?: unknown } | null)?.public_key;
    return typeof key === 'string' && key.length > 0 ? key : null;
  } catch {
    return null;
  }
}
