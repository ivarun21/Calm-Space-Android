// Self-host on-air (OTA) update: chhoti JS/UI wali cheez Play
// Store gaye bina phone par pahunch jaye. Manifest apne GitHub
// Pages update server se aata hai, Expo/EAS server se nahi. App khulte hi aur wapas
// foreground aane par peeche check + download hota hai, download
// ho jaye to chhota sa message dikhta hai aur update agle app
// restart par apne aap lag jata hai. App beech mein band ya
// zabardasti restart kabhi nahi hota, aur slow/no internet par
// ye chup-chaap ruk jata hai, app kabhi nahi rukti.
//
// Dhyaan: native change (naya native module, permission, SDK)
// OTA se nahi ja sakta. Aisi cheez ke liye runtimeVersion badha
// kar Play Store par naya AAB dena padega.

import * as Updates from 'expo-updates';
import Toast from 'react-native-toast-message';

import { logger } from './logger';

let checking = false;
const appStartedAt = Date.now();
let lastToastUpdateId: string | null = null;
let errorToastShown = false;

// Aakhri check ka sach, taaki fail chup-chaap na rahe. Settings ya
// debugging me ye dikhaya ja sakta hai.
export type OtaStatus =
  | { state: 'not-checked' }
  | { state: 'up-to-date'; checkedAt: number }
  | { state: 'downloading'; updateId: string }
  | { state: 'downloaded'; updateId: string }
  | { state: 'error'; message: string; checkedAt: number };

let lastStatus: OtaStatus = { state: 'not-checked' };

export function getOtaStatus(): OtaStatus {
  return lastStatus;
}

/** Peeche update check + download. Kabhi throw nahi karta. */
export async function checkForOtaUpdateInBackground(): Promise<void> {
  if (checking || __DEV__ || !Updates.isEnabled) return;
  checking = true;
  let stage = 'check';
  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) {
      lastStatus = { state: 'up-to-date', checkedAt: Date.now() };
      return;
    }
    const updateId = result.manifest?.id ?? 'update';
    lastStatus = { state: 'downloading', updateId };
    if (lastToastUpdateId !== updateId) {
      lastToastUpdateId = updateId;
      Toast.show({
        type: 'info',
        text1: 'Downloading update',
        text2: 'Please wait a moment.',
        position: 'top',
        visibilityTime: 3000,
      });
    }
    stage = 'download';
    const fetched = await Updates.fetchUpdateAsync();
    if (fetched.isNew) {
      lastStatus = { state: 'downloaded', updateId };
      // App abhi-abhi khuli hai to update wahi laga do, taaki naya
      // kaam turant dikhe. App chal rahi ho to beech mein restart
      // nahi, update agle open par apne aap lag jayega.
      if (Date.now() - appStartedAt < 60000) {
        Toast.show({
          type: 'success',
          text1: 'Update downloaded',
          text2: 'Applying the update now.',
          position: 'top',
          visibilityTime: 2000,
        });
        stage = 'apply';
        await Updates.reloadAsync();
        return;
      }
      Toast.show({
        type: 'success',
        text1: 'Update downloaded',
        text2: 'It will apply next time you open the app.',
        position: 'top',
        visibilityTime: 3000,
      });
    }
  } catch (error) {
    // Pehle ye fail bilkul chup rehta tha, isliye pata hi nahi
    // chalta tha update kyun nahi aaya. Ab asli wajah log me aur
    // ek baar chhote message me dikhti hai; app phir bhi chalti
    // rehti hai aur agli baar phir try hota hai.
    const rawMessage =
      error instanceof Error ? error.message : 'Update check failed';
    const message = `${stage}: ${rawMessage}`;
    lastStatus = { state: 'error', message, checkedAt: Date.now() };
    logger.warn(`OTA update check failed: ${message}`);
    if (!errorToastShown) {
      errorToastShown = true;
      Toast.show({
        type: 'error',
        text1: 'Update check failed',
        // Asli wajah yahi dikhe, taaki screenshot se pakdi jaye;
        // pehle generic message se wajah kabhi samajh nahi aati thi.
        text2: message.slice(0, 180),
        position: 'top',
        visibilityTime: 8000,
      });
    }
  } finally {
    checking = false;
  }
}
