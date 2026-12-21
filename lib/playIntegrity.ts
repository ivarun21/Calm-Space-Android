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

import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { logger } from './logger';
import { supabase } from './supabase';

let preparedFor: string | null = null;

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
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const AppIntegrity = require('@expo/app-integrity') as {
      prepareIntegrityTokenProviderAsync: (n: string) => Promise<void>;
      requestIntegrityCheckAsync: (hash: string) => Promise<string>;
    };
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
 * Edge Function) se verdict lena. Fail-open hai — project number na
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

    // requestHash is user + is pal se bandha hai, taaki token kisi
    // aur action/user par dobara na chal sake. Server hash aur
    // token ka samay dono jaanchta hai.
    const Crypto = require('expo-crypto') as {
      digestStringAsync: (algo: string, value: string) => Promise<string>;
      CryptoDigestAlgorithm: { SHA256: string };
    };
    const requestHash = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `calm-space:app-start:${userId}:${Date.now()}`,
    );

    const token = await requestPlayIntegrityToken(requestHash);
    if (!token) return null;

    const { data: verdict, error } = await supabase.functions.invoke(
      'verify-integrity',
      { body: { token, requestHash } },
    );
    if (error || !verdict?.ok) return null;
    return {
      trusted: verdict.trusted === true,
      appVerdict: typeof verdict.appVerdict === 'string' ? verdict.appVerdict : null,
      deviceVerdict: Array.isArray(verdict.deviceVerdict) ? verdict.deviceVerdict : [],
      licensingVerdict:
        typeof verdict.licensingVerdict === 'string' ? verdict.licensingVerdict : null,
    };
  } catch {
    logger.warn('Play Integrity server check unavailable');
    return null;
  }
}
