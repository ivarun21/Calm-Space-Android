// Self-host on-air (OTA) update: chhoti JS/UI wali cheez Play
// Store gaye bina phone par pahunch jaye. Manifest apne GitHub
// Pages update server se aata hai, Expo/EAS server se nahi.
//
// Varun ka order (25 Dec 2026): OTA update har kisi ke phone
// me jaye, toggle ON/OFF ka koi chakkar nahi, toggle wala
// baad me theek karenge. Phone Updates system (Moderation >
// Phone Updates list) waise hi rehta hai, sirf update rokne
// wala gate hata hai. Update time minimum: app khulte hi
// check, phir har 0.9 second me peeche check, download hote hi
// turant lag jaye. Slow/no internet par ye chup-chaap ruk
// jata hai, app kabhi nahi rukti.
//
// Dhyaan: native change (naya native module, permission, SDK)
// OTA se nahi ja sakta. Aisi cheez ke liye runtimeVersion badha
// kar Play Store par naya AAB dena padega.

import * as Updates from 'expo-updates';
import Toast from 'react-native-toast-message';

import { logger } from './logger';

let checking = false;
let lastToastUpdateId: string | null = null;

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

/** Peeche update check + download. Kabhi throw nahi karta. */
export async function checkForOtaUpdateInBackground(): Promise<void> {
  if (__DEV__ || !Updates.isEnabled) return;
  // Push hote hi secondon me pata chale: pehli call ke baad har
  // 0.9 second me peeche check chalta rehta hai (Varun: speed 0.9 second).
  if (!pollStarted) {
    pollStarted = true;
    setInterval(() => {
      void checkForOtaUpdateInBackground();
    }, 900);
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
