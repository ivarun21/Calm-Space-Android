// Play Integrity (Android): Google se token lekar server ko bhejna.
// Token ka asal matlab server par decode hota hai (Supabase Edge
// Function verify-integrity), app khud verdict par bharosa nahi karta.
//
// Chalane ke liye chahiye:
// 1. Google Cloud project number app.json extra.playIntegrityCloudProjectNumber
//    mein (Play Console > Protected with Play > Play Integrity mein
//    project link karne par milta hai).
// 2. Edge Function deploy + Google service account secret.
// Tab tak ye chup-chaap null deta hai, app rukta nahi.

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { logger } from './logger';
import { supabase } from './supabase';

let preparedFor: string | null = null;
// Isi process mein do app-start call ek saath aa jayein to bhi
// ek user ki ek hi jaanch ho.
const checkedThisProcess = new Set<string>();

export function playIntegrityCheckedStorageKey(userId: string): string {
  return `play_integrity_checked:${userId}`;
}

/** Bharat ka calendar din (Asia/Kolkata), YYYY-MM-DD. */
export function playIntegrityDayKey(now: Date = new Date()): string {
  const india = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000);
  return india.toISOString().slice(0, 10);
}

export function playIntegrityCloudProjectNumber(): string | null {
  const value = Constants.expoConfig?.extra?.playIntegrityCloudProjectNumber;
  return typeof value === 'string' && /^[0-9]+$/.test(value) ? value : null;
}

/**
 * Ek action ke liye integrity token. requestHash us action se bandha
 * hota hai (jaise user id + samay ka hash). Token na mile to null —
 * caller app ko roke nahi, sirf server-side checking skip hogi.
 */
export async function requestPlayIntegrityToken(
  requestHash: string,
): Promise<string | null> {
  if (Platform.OS !== 'android') return null;
  const projectNumber = playIntegrityCloudProjectNumber();
  if (!projectNumber) return null;
  try {
    // Alpha module hai; na mile to app crash na ho isliye lazy load.
    const AppIntegrity = await import('@expo/app-integrity');
    if (preparedFor !== projectNumber) {
      await AppIntegrity.prepareIntegrityTokenProviderAsync(projectNumber);
      preparedFor = projectNumber;
    }
    try {
      return await AppIntegrity.requestIntegrityCheckAsync(requestHash);
    } catch {
      // Provider expire ho sakta hai; ek baar dobara prepare karke try.
      preparedFor = null;
      await AppIntegrity.prepareIntegrityTokenProviderAsync(projectNumber);
      preparedFor = projectNumber;
      return await AppIntegrity.requestIntegrityCheckAsync(requestHash);
    }
  } catch {
    logger.warn('Play Integrity token unavailable');
    return null;
  }
}

export interface PlayIntegrityVerdict {
  trusted: boolean;
  appVerdict: string | null;
  deviceVerdict: string[];
  licensingVerdict: string | null;
}

/**
 * App-start integrity check: token lekar server (verify-integrity
 * Edge Function) se verdict lena. Din mein ek user ki ek hi jaanch
 * hoti hai; usi din dobara app khulne par jaanch nahi hoti, taaki
 * Google ki roz wali seema bache. Fail-open hai — project number na
 * ho, login na ho, network ya server fail ho, to null aur app normal
 * chalega. Verdict par app khud koi rok nahi lagata; rok lagani ho to
 * server-side action par lagni chahiye, yahan nahi.
 */
export async function verifyPlayIntegrityOnServer(): Promise<PlayIntegrityVerdict | null> {
  try {
    if (!playIntegrityCloudProjectNumber()) return null;
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user?.id;
    if (!userId) return null;

    const today = playIntegrityDayKey();
    const processKey = `${userId}:${today}`;
    if (checkedThisProcess.has(processKey)) return null;
    // Do call ek saath aayein to dusri yahin ruk jaye.
    checkedThisProcess.add(processKey);
    const storageKey = playIntegrityCheckedStorageKey(userId);
    const lastCheckedDay = await AsyncStorage.getItem(storageKey).catch(
      () => null,
    );
    if (lastCheckedDay === today) return null;

    // requestHash is user + is pal se bandha hai, taaki token kisi
    // aur action/user par dobara na chal sake. Server hash aur
    // token ka samay dono jaanchta hai.
    const Crypto = await import('expo-crypto');
    const requestHash = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `calm-space:app-start:${userId}:${Date.now()}`,
    );

    const token = await requestPlayIntegrityToken(requestHash);
    if (!token) {
      // Token bana hi nahi, Google ki seema use nahi hui; agli baar
      // app khulne par koshish ho sakti hai.
      checkedThisProcess.delete(processKey);
      return null;
    }

    // Server ko bhejne se pehle aaj ka marker laga do. Jawab raste
    // mein kho jaye to bhi usi din dobara jaanch nahi hogi, kyunki
    // Google par decode ho chuka ho sakta hai.
    await AsyncStorage.setItem(storageKey, today).catch(() => undefined);

    const { data: verdict, error } = await supabase.functions.invoke(
      'verify-integrity',
      { body: { token, requestHash } },
    );
    if (error || !verdict?.ok) return null;
    const result: PlayIntegrityVerdict = {
      trusted: verdict.trusted === true,
      appVerdict: typeof verdict.appVerdict === 'string' ? verdict.appVerdict : null,
      deviceVerdict: Array.isArray(verdict.deviceVerdict) ? verdict.deviceVerdict : [],
      licensingVerdict:
        typeof verdict.licensingVerdict === 'string' ? verdict.licensingVerdict : null,
    };
    // Verdict ka sirf internal log signal: token/user detail nahi,
    // aur is par koi user block/rok nahi lagti (fail-open). Trusted
    // verdict ka dawa sirf Play build par phone check se hoga.
    const signal = {
      trusted: result.trusted,
      appVerdict: result.appVerdict,
      deviceVerdict: result.deviceVerdict,
      licensingVerdict: result.licensingVerdict,
    };
    // info release mein chup rehta hai, isliye untrusted par warn.
    if (result.trusted) logger.info('Play Integrity verdict', signal);
    else logger.warn('Play Integrity verdict', signal);
    return result;
  } catch {
    logger.warn('Play Integrity server check unavailable');
    return null;
  }
}
