// Play Store update check (Varun, 17 Dec 2026): app khulte hi
// Supabase ki app_version setting se pata chalta hai ki naya version
// aaya hai ya nahi. Naya ho to banner, aur version minimum se
// neeche ho to Update Now wali force screen, app aage nahi badhega.
// Agla Play version (code 21) security update hai: latest aur
// minimum dono 21 rakhne par purana app rukega, uske baad sirf
// latest badhane se normal banner aayega, aur app zyada purana ho
// jaye to minimum phir badha kar Update Now wapas aa jayega.
// Setting ek baar mil jaye to phone mein save rehti hai, taaki
// network na ho tab bhi purana app aage na badhe. Setting kabhi
// mili hi na ho ya galat ho to app normal chalega, galti se koi
// block nahi hoga.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';

export const PLAY_PACKAGE_ID = 'com.calmspace.helpdeskapp';
export const PLAY_STORE_MARKET_URL = `market://details?id=${PLAY_PACKAGE_ID}`;
export const PLAY_STORE_WEB_URL =
  `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE_ID}`;

// Version/versionCode OTA se kabhi nahi badhta (Varun, 29 Dec 2026):
// sirf asal native Play build ka number chalega. Varun jab Play
// Store par naya build dalega tabhi version badhega; GitHub/code
// update ya OTA se displayed version kabhi nahi badlega.

export interface AppVersionConfig {
  latestVersionCode: number;
  minSupportedVersionCode: number;
  updateMessage: string | null;
}

export type AppUpdateDecision =
  | { kind: 'none' }
  | { kind: 'optional'; config: AppVersionConfig }
  | { kind: 'force'; config: AppVersionConfig };

function positiveInt(value: unknown): number | null {
  const num = typeof value === 'string' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num)) return null;
  const rounded = Math.floor(num);
  return rounded > 0 ? rounded : null;
}

/** Database row ko saaf config mein badlo; galat ho to null. */
export function parseAppVersionConfig(row: unknown): AppVersionConfig | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  const latest = positiveInt(record.latest_version_code);
  const minSupported = positiveInt(record.min_supported_version_code);
  if (latest === null || minSupported === null) return null;
  // Ulti setting (min latest se bada) galti maani jayegi, block nahi.
  if (minSupported > latest) return null;
  const message = typeof record.update_message === 'string'
    ? record.update_message.trim().slice(0, 300)
    : '';
  return {
    latestVersionCode: latest,
    minSupportedVersionCode: minSupported,
    updateMessage: message || null,
  };
}

export function decideAppUpdate(
  currentVersionCode: number,
  config: AppVersionConfig | null,
): AppUpdateDecision {
  if (!config) return { kind: 'none' };
  const current = positiveInt(currentVersionCode);
  if (current === null) return { kind: 'none' };
  // Pichhla version (latest se ek peeche, jaise 23 jab latest 24
  // hai) kabhi force par nahi atkega: Play Store par update kuch
  // phone par der se dikhta hai, isliye use sirf soft banner milega
  // taaki update dikhe bhi aur app chale bhi. Usse purana force.
  if (current === config.latestVersionCode - 1) return { kind: 'optional', config };
  if (current < config.minSupportedVersionCode) return { kind: 'force', config };
  if (current < config.latestVersionCode) return { kind: 'optional', config };
  return { kind: 'none' };
}

export interface NativeVersionSources {
  applicationCode?: unknown;
  applicationName?: unknown;
  constantsCode?: unknown;
  constantsName?: unknown;
}

/**
 * Asal installed build ka number. OTA bundle mein Constants ke
 * native fields khaali aa sakte hain (wahi Settings mein 0 ki
 * wajah thi), isliye pehle expo-application — woh phone par lage
 * asal package se padhta hai, OTA/code bump se kabhi nahi badhta.
 */
export function resolveNativeAppVersion(
  sources: NativeVersionSources,
): { code: number; name: string } {
  const code = positiveInt(sources.applicationCode)
    ?? positiveInt(sources.constantsCode) ?? 0;
  const rawName = [sources.applicationName, sources.constantsName]
    .find((v) => typeof v === 'string' && v.trim());
  return { code, name: typeof rawName === 'string' ? rawName.trim() : '' };
}

/** Is build ka versionCode (Android) aur version naam — sirf native. */
export function currentAppVersion(): { code: number; name: string } {
  return resolveNativeAppVersion({
    applicationCode: Application.nativeBuildVersion,
    applicationName: Application.nativeApplicationVersion,
    constantsCode: Constants.nativeBuildVersion,
    constantsName: Constants.nativeApplicationVersion,
  });
}

const NATIVE_VERSION_CACHE_KEY = 'calm-space:native-version';

export function effectiveAppVersion(
  native: { code: number; name: string },
  _firebaseReady?: boolean,
): { code: number; name: string } {
  return native;
}

export async function readEffectiveAppVersion(): Promise<{ code: number; name: string }> {
  const current = currentAppVersion();
  try {
    if (current.code > 0) {
      await AsyncStorage.setItem(NATIVE_VERSION_CACHE_KEY, JSON.stringify(current));
      return current;
    }
    // Native number kisi wajah se na mile to aakhri asal number
    // dikhao, 0 kabhi nahi. Cache sirf asal native se banta hai,
    // isliye OTA se version aage nahi badh sakta.
    const raw = await AsyncStorage.getItem(NATIVE_VERSION_CACHE_KEY);
    if (raw) {
      const cached = JSON.parse(raw) as { code?: unknown; name?: unknown };
      const code = positiveInt(cached.code);
      if (code !== null) {
        return {
          code,
          name: current.name
            || (typeof cached.name === 'string' ? cached.name.trim() : ''),
        };
      }
    }
  } catch {
    // Cache na mile to jo native mila wahi chalega.
  }
  return current;
}

const FETCH_TIMEOUT_MS = 4000;

// Aakhri sahi setting phone mein save rehti hai. Ek baar purane app
// ko pata chal jaye ki update compulsory hai, to network band karke
// ya der lagne par bhi woh aage nahi badhega. Nayi setting milte hi
// save wali badal jati hai.
const CONFIG_CACHE_KEY = 'calm-space:app-version-config';

export async function readCachedAppVersionConfig(): Promise<AppVersionConfig | null> {
  try {
    const raw = await AsyncStorage.getItem(CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return parseAppVersionConfig({
      latest_version_code: parsed.latestVersionCode,
      min_supported_version_code: parsed.minSupportedVersionCode,
      update_message: parsed.updateMessage,
    });
  } catch {
    return null;
  }
}

export async function cacheAppVersionConfig(
  config: AppVersionConfig,
): Promise<void> {
  try {
    await AsyncStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(config));
  } catch {
    // Save na ho to agli baar setting phir network se aayegi, bas.
  }
}

/**
 * Remote setting padho aur save karo. Network fail ho ya der lage
 * to save wali aakhri setting chalegi; woh bhi na ho to null, app
 * bina ruke normal chalega.
 */
export async function fetchAppVersionConfig(): Promise<AppVersionConfig | null> {
  try {
    const query = supabase
      .from('app_version')
      .select('latest_version_code, min_supported_version_code, update_message')
      .eq('id', true)
      .maybeSingle();
    const timeout = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), FETCH_TIMEOUT_MS);
    });
    const result = await Promise.race([query, timeout]);
    if (!result || result.error) return readCachedAppVersionConfig();
    const config = parseAppVersionConfig(result.data);
    if (!config) return readCachedAppVersionConfig();
    await cacheAppVersionConfig(config);
    return config;
  } catch (error) {
    logger.warn('App version check failed, using saved setting', error);
    return readCachedAppVersionConfig();
  }
}

// "Later" dabane par wahi update ek din tak dobara nahi dikhega;
// usse naya version aate hi banner phir aa jayega.
const SNOOZE_KEY = 'calm-space:update-snooze';
export const UPDATE_SNOOZE_MS = 24 * 60 * 60 * 1000;

export function isUpdateSnoozed(
  snooze: { versionCode: number; at: number } | null,
  latestVersionCode: number,
  now: number,
): boolean {
  if (!snooze) return false;
  return snooze.versionCode >= latestVersionCode
    && now - snooze.at < UPDATE_SNOOZE_MS;
}

export async function readUpdateSnooze(): Promise<{ versionCode: number; at: number } | null> {
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { versionCode?: unknown; at?: unknown };
    const versionCode = positiveInt(parsed.versionCode);
    const at = typeof parsed.at === 'number' ? parsed.at : null;
    if (versionCode === null || at === null) return null;
    return { versionCode, at };
  } catch {
    return null;
  }
}

export async function snoozeUpdate(latestVersionCode: number): Promise<void> {
  try {
    await AsyncStorage.setItem(
      SNOOZE_KEY,
      JSON.stringify({ versionCode: latestVersionCode, at: Date.now() }),
    );
  } catch {
    // Snooze save na ho to banner agli baar phir dikhega, bas.
  }
}

/** Update button: Play Store app kholo, na khule to web page. */
export async function openPlayStore(): Promise<boolean> {
  if (Platform.OS === 'android') {
    try {
      await Linking.openURL(PLAY_STORE_MARKET_URL);
      return true;
    } catch {
      // Play Store app nahi khula, web wala rasta try karo.
    }
  }
  try {
    await Linking.openURL(PLAY_STORE_WEB_URL);
    return true;
  } catch (error) {
    logger.warn('Could not open Play Store', error);
    return false;
  }
}

export type AppVersionSaveResult =
  | { ok: true; config: AppVersionConfig }
  | { ok: false; message: string };

/**
 * Admin setting save karo. Apne phone ke version se bada min rakhne
 * par mana kar do, warna admin khud force screen par fas jayega aur
 * setting wapas badal hi nahi payega.
 */
export function validateAppVersionInput(input: {
  latestVersionCode: string;
  minSupportedVersionCode: string;
  updateMessage: string;
  currentVersionCode: number;
}): { ok: true; config: AppVersionConfig } | { ok: false; message: string } {
  const latest = positiveInt(input.latestVersionCode.trim());
  const minSupported = positiveInt(input.minSupportedVersionCode.trim());
  if (latest === null) {
    return { ok: false, message: 'Enter the latest version code as a valid number.' };
  }
  if (minSupported === null) {
    return { ok: false, message: 'Enter the minimum version code as a valid number.' };
  }
  if (minSupported > latest) {
    return { ok: false, message: 'The minimum version cannot be greater than the latest version.' };
  }
  if (minSupported > input.currentVersionCode) {
    return {
      ok: false,
      message: 'The minimum version is higher than this phone\'s version. Update your own app first, then raise it, or you will lock yourself out.',
    };
  }
  const message = input.updateMessage.trim().slice(0, 300);
  return {
    ok: true,
    config: {
      latestVersionCode: latest,
      minSupportedVersionCode: minSupported,
      updateMessage: message || null,
    },
  };
}

export async function saveAppVersionConfig(
  config: AppVersionConfig,
): Promise<AppVersionSaveResult> {
  try {
    const { data, error } = await supabase
      .from('app_version')
      .upsert({
        id: true,
        latest_version_code: config.latestVersionCode,
        min_supported_version_code: config.minSupportedVersionCode,
        update_message: config.updateMessage,
        updated_at: new Date().toISOString(),
      })
      .select('latest_version_code, min_supported_version_code, update_message')
      .maybeSingle();
    if (error) {
      logger.warn('App version setting save failed', error);
      return {
        ok: false,
        message: 'The setting could not be saved. Check that the database setup is live, then try again.',
      };
    }
    const saved = parseAppVersionConfig(data) ?? config;
    // Save hoti hi phone wali copy bhi nayi karo: warna section
    // dobara khulne par purani cached setting pehle dikhti thi.
    await cacheAppVersionConfig(saved);
    return { ok: true, config: saved };
  } catch (error) {
    logger.warn('App version setting save failed', error);
    return { ok: false, message: 'The setting could not be saved. Check your connection and try again.' };
  }
}
