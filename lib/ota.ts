// OTA update (Varun, 25 Dec 2026 — purana poora hata kar naya).
//
// Ek hi seedha raasta hai, koi toggle/select wala chakkar nahi:
// GitHub ui-ux par push -> GitHub Actions bundle banakar GitHub
// Pages par rakhta hai -> Supabase ota-manifest function wahi
// manifest phone ko deta hai -> har phone update le leta hai.
//
// Phone taraf sirf ye file hai: app khulte hi, foreground aane
// par, aur app khuli ho to har 5 second me peeche check. Naya
// update mile to download karke turant laga do. Fail ho to chup
// chaap agli baar phir try — user ko error kabhi nahi dikhta,
// app kabhi rukti nahi.
//
// Native change (naya native module/permission/SDK) OTA se nahi
// ja sakta; uske liye runtimeVersion badha kar naya APK/AAB lagega.

import { AppState } from 'react-native';
import * as Updates from 'expo-updates';

import { logger } from './logger';

const CHECK_EVERY_MS = 5_000;
let busy = false;

async function checkOnce(): Promise<void> {
  if (__DEV__ || !Updates.isEnabled || busy) return;
  busy = true;
  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) return;
    const fetched = await Updates.fetchUpdateAsync();
    // Download pehle ho chuka ho to isNew false aata hai, phir bhi
    // reload zaroori hai warna update phone par pada rehta hai,
    // lagta kabhi nahi (26 Dec: Settings line gayab rahi).
    if (fetched.isNew || result.isAvailable) await Updates.reloadAsync();
  } catch (error) {
    // Chup chaap: net band ho ya server ek pal fail ho, agli
    // check par khud theek ho jayega. User ko kuch nahi dikhana.
    logger.warn(
      `OTA check fail: ${error instanceof Error ? error.message : 'unknown'}`,
    );
  } finally {
    busy = false;
  }
}

/** App khulte hi ek baar bulao; band karne wala function wapas milta hai. */
export function startOtaUpdates(): () => void {
  void checkOnce();
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') void checkOnce();
  });
  const timer = setInterval(() => {
    if (AppState.currentState === 'active') void checkOnce();
  }, CHECK_EVERY_MS);
  return () => {
    sub.remove();
    clearInterval(timer);
  };
}
