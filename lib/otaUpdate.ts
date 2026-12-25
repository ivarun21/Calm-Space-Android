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
// phone ko jayegi. Toggle OFF par update kabhi nahi aana
// chahiye (Varun, 25 Dec 2026): server se pakka "haan" na mile
// — SQL live na ho, internet band ho, ya jawab samajh na aaye
// — to update nahi milega. Pehle yahan ulta tha (jawab na mile
// to update jaane do), isiliye OFF wale phone par bhi update
// aa gaya tha.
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

// Phone ka code update server ko bhi bhejo, taaki app khulte
// hi hone wala native check bhi toggle rule se bandha rahe.
// Ye code native hisse me reh jata hai, isliye agli baar app
// khulne par JS chalne se pehle wala check bhi code ke saath
// jata hai aur server OFF wale phone ko manifest deta hi nahi.
async function stampPhoneCodeForUpdateServer(): Promise<string> {
  const code = await getPhoneCode();
  try {
    await Updates.setExtraParamAsync('calm-device-code', code);
  } catch {
    // Purana APK/module na mile to JS wala rule neeche phir bhi
    // chalega; server wala bandobast naye bundle se lagega.
  }
  return code;
}

async function updateAllowedForThisPhone(updateId: string): Promise<boolean> {
  try {
    const code = await stampPhoneCodeForUpdateServer();
    const { data, error } = await supabase.rpc('phone_update_allowed', {
      p_device_code: code,
      p_manifest_id: updateId,
    });
    // Sirf pakka "haan" par update. Error, khaali ya ajeeb jawab
    // matlab naa — OFF wale phone par update kabhi nahi.
    return !error && data === true;
  } catch {
    return false;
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
    }, 15000);
  }
  if (checking) return;
  checking = true;
  let stage = 'check';
  try {
    await stampPhoneCodeForUpdateServer();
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
    // Download se theek pehle dobara poochho: beech me toggle
    // OFF kar diya gaya ho to download shuru hi na ho. Ek baar
    // download ho gaya update agle khulne par lag jata hai,
    // isliye rok download se pehle hi pakki honi chahiye.
    if (!(await updateAllowedForThisPhone(updateId))) {
      lastStatus = { state: 'up-to-date', checkedAt: Date.now() };
      return;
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
    // User ko daraane wala error kabhi nahi: chup chaap retry.
  } finally {
    checking = false;
  }
}
