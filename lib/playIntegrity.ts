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
