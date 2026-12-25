// Self-host on-air (OTA) update: chhoti JS/UI wali cheez Play
// Store gaye bina phone par pahunch jaye. Manifest apne GitHub
// Pages update server se aata hai, Expo/EAS server se nahi. App khulte hi aur wapas
// foreground aane par peeche check + download hota hai, download
// ho jaye to chhota sa message dikhta hai aur update agle app
// restart par apne aap lag jata hai. App beech mein band ya
// zabardasti restart kabhi nahi hota, aur slow/no internet par
// ye chup-chaap ruk jata hai, app kabhi nahi rukti.
//
// Phone Updates wala rule (Varun, 25 Dec 2026): naya update
// pehle sirf un phone ko milega jinka toggle Moderation >
// Phone Updates me ON hai. "Update All" dabane par wahi update
// sabke liye khul jata hai; agli nayi push phir sirf ON wale
// phone ko jayegi. Server se jawab na mile (SQL live na ho ya
// internet band ho) to update rokna nahi hai — purana tareeka
// chalega, taaki koi phone atke nahi.
//
// Dhyaan: native change (naya native module, permission, SDK)
// OTA se nahi ja sakta. Aisi cheez ke liye runtimeVersion badha
// kar Play Store par naya AAB dena padega.

import * as Updates from 'expo-updates';
import Toast from 'react-native-toast-message';

import { logger } from './logger';
import { getPhoneCode } from './phoneDevice';
import { supabase } from './supabase';

let checking = false;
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

let pollStarted = false;

// Toggle wala jawab har second server se na poochna pade:
// ek update ke liye jawab 10 second yaad rakho. Toggle ON
// karte hi zyada se zyada 10 second me update aa jayega.
let allowedCache: { updateId: string; allowed: boolean; at: number } | null =
  null;

async function updateAllowedForThisPhone(updateId: string): Promise<boolean> {
  if (
    allowedCache &&
    allowedCache.updateId === updateId &&
    Date.now() - allowedCache.at < 10_000
  ) {
    return allowedCache.allowed;
  }
  try {
    const code = await getPhoneCode();
    const { data, error } = await supabase.rpc('phone_update_allowed', {
      p_device_code: code,
      p_manifest_id: updateId,
    });
    if (error || typeof data !== 'boolean') {
      // Server se pakka jawab nahi mila: update mat roko.
      return true;
    }
    allowedCache = { updateId, allowed: data, at: Date.now() };
    return data;
  } catch {
    return true;
  }
}

/** Peeche update check + download. Kabhi throw nahi karta. */
export async function checkForOtaUpdateInBackground(): Promise<void> {
  if (__DEV__ || !Updates.isEnabled) return;
  // Push hote hi secondon me pata chale: pehli call ke baad har
  // 1 second me peeche check chalta rehta hai (pehle 20 second tha).
  if (!pollStarted) {
    pollStarted = true;
    setInterval(() => {
      void checkForOtaUpdateInBackground();
    }, 1000);
  }
  if (checking) return;
  checking = true;
  let stage = 'check';
  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) {
      lastStatus = { state: 'up-to-date', checkedAt: Date.now() };
      return;
    }
    const updateId = result.manifest?.id ?? 'update';
    // Is phone ka toggle OFF hai aur Update All bhi nahi hua,
    // to ye update is phone ke liye hai hi nahi: chup chaap
    // purana version chalta rahe, koi message nahi.
    if (!(await updateAllowedForThisPhone(updateId))) {
      lastStatus = { state: 'up-to-date', checkedAt: Date.now() };
      return;
    }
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
      // Varun ka order: update download hote hi turant lag jaye,
      // agle open ka intezaar nahi.
      Toast.show({
        type: 'success',
        text1: 'Update downloaded',
        text2: 'Applying the update now.',
        position: 'top',
        visibilityTime: 1500,
      });
      stage = 'apply';
      await Updates.reloadAsync();
      return;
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
