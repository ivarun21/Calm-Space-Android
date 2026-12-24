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

/** Peeche update check + download. Kabhi throw nahi karta. */
export async function checkForOtaUpdateInBackground(): Promise<void> {
  if (checking || __DEV__ || !Updates.isEnabled) return;
  checking = true;
  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) return;
    const updateId = result.manifest?.id ?? 'update';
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
    const fetched = await Updates.fetchUpdateAsync();
    if (fetched.isNew) {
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
  } catch {
    // Slow/no internet ya update server na mile: app waise hi
    // chalti rahegi, agli baar khulne par phir try hoga.
    logger.warn('OTA update check skipped');
  } finally {
    checking = false;
  }
}
