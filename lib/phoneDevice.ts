import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import * as Crypto from 'expo-crypto';
import { supabase } from '@/lib/supabase';

// Phone ka code: pehli baar app khulne par khud banta hai aur
// phone ke secure hisse me rehta hai. User ko kabhi pata nahi
// lagta ki phone ki detail/code gaya hai — koi message, koi
// screen nahi; ye sirf Support Team ke Moderation > Phone
// Updates tab me dikhta hai. Account badalne ya logout se code
// nahi badalta; app hatakar dobara dalne par naya code banta hai.

const PHONE_CODE_KEY = 'calm_phone_code_v1';
const PHONE_SESSION_KEY = 'calm_phone_session_v1';

// Phone ki stable pehchan: app delete karke dobara download
// karne par bhi wahi phone pehchana jaye, duplicate entry na
// bane (Varun, 25 Dec 2026). Asli pehchan server ko nahi
// jaati, sirf uska hash jaata hai. Module na mile (purana
// APK) to chup chaap bina stable pehchan ke chalega.
async function stablePhoneId(): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Application = require('expo-application');
    const raw: string | null =
      Application.getAndroidId?.() ??
      (await Application.getIosIdForVendorAsync?.()) ??
      null;
    if (!raw) return null;
    return await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `calm-phone:${raw}`,
    );
  } catch {
    return null;
  }
}

// Session token: har login session ka apna token, hash bankar
// server par rehta hai. Logout par token aur account detail
// dono hat jate hain; app delete par token phone se ud jata
// hai aur dobara download par stable pehchan se wahi ek
// entry naye token ke saath taaza ho jati hai.
async function sessionTokenHash(rotate = false): Promise<string | null> {
  try {
    let token = rotate
      ? null
      : await SecureStore.getItemAsync(PHONE_SESSION_KEY);
    if (!token) {
      token = Crypto.randomUUID();
      await SecureStore.setItemAsync(PHONE_SESSION_KEY, token);
    }
    return await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `calm-session:${token}`,
    );
  } catch {
    return null;
  }
}

let cachedCode: string | null = null;

function makePhoneCode(): string {
  // 6 ankon ka code, pehla ank 0 nahi.
  let code = String(1 + Math.floor(Math.random() * 9));
  for (let i = 0; i < 5; i += 1) {
    code += String(Math.floor(Math.random() * 10));
  }
  return code;
}

export async function getPhoneCode(): Promise<string> {
  if (cachedCode) return cachedCode;
  try {
    const saved = await SecureStore.getItemAsync(PHONE_CODE_KEY);
    if (saved && /^[0-9]{6}$/.test(saved)) {
      cachedCode = saved;
      return saved;
    }
  } catch {
    // Secure hissa na mile to neeche naya code banega.
  }
  const code = makePhoneCode();
  cachedCode = code;
  try {
    await SecureStore.setItemAsync(PHONE_CODE_KEY, code);
  } catch {
    // Save na ho to is baar ka code chalega, agli baar naya banega.
  }
  return code;
}

// Phone par installed app ka asal version, jaise "2.0.3 (23)".
// Native version pehle: purana APK hai to purana version hi
// dikhega, latest download hai to latest. OTA bundle ke config
// se version nahi lena, woh purane APK par bhi naya dikha sakta hai.
export function installedAppVersion(): string | null {
  const name =
    (Constants.nativeAppVersion || '').trim() ||
    (Constants.expoConfig?.version || '').trim();
  if (!name) return null;
  const code =
    (Constants.nativeBuildVersion || '').trim() ||
    (Constants.expoConfig?.android?.versionCode != null
      ? String(Constants.expoConfig.android.versionCode)
      : '');
  return code && code !== name ? `${name} (${code})` : name;
}

export function phoneName(): string {
  return (
    Device.deviceName ||
    Device.modelName ||
    [Device.brand, Device.modelName].filter(Boolean).join(' ') ||
    'Phone'
  );
}

// Model ka proper naam, jaise "Samsung Galaxy Z Fold4" ya
// "Apple iPhone 13 Pro". Kuch phone sirf number dete hain
// (SM-F936B), unka asal naam yahan se milta hai; jo na mile
// wahan brand + number dikhta hai. Phone Updates me search
// isi se hota hai, taaki same model ke kai phone account
// naam se alag pehchane jayen (Varun, 25 Dec 2026).
const MODEL_NAMES: Record<string, string> = {
  'SM-F936B': 'Samsung Galaxy Z Fold4',
  'SM-F946B': 'Samsung Galaxy Z Fold5',
  'SM-F956B': 'Samsung Galaxy Z Fold6',
  'SM-F966B': 'Samsung Galaxy Z Fold7',
  'SM-F721B': 'Samsung Galaxy Z Flip4',
  'SM-F731B': 'Samsung Galaxy Z Flip5',
  'SM-F741B': 'Samsung Galaxy Z Flip6',
  'SM-F766B': 'Samsung Galaxy Z Flip7',
  'SM-S918B': 'Samsung Galaxy S23 Ultra',
  'SM-S928B': 'Samsung Galaxy S24 Ultra',
  'SM-S938B': 'Samsung Galaxy S25 Ultra',
  'SM-S911B': 'Samsung Galaxy S23',
  'SM-S921B': 'Samsung Galaxy S24',
  'SM-S931B': 'Samsung Galaxy S25',
  'SM-S916B': 'Samsung Galaxy S23+',
  'SM-S926B': 'Samsung Galaxy S24+',
  'SM-S936B': 'Samsung Galaxy S25+',
  'SM-S906B': 'Samsung Galaxy S22+',
  'SM-S908B': 'Samsung Galaxy S22 Ultra',
  'SM-S901B': 'Samsung Galaxy S22',
  'SM-G998B': 'Samsung Galaxy S21 Ultra',
  'SM-G991B': 'Samsung Galaxy S21',
  'SM-A546B': 'Samsung Galaxy A54',
  'SM-A356B': 'Samsung Galaxy A35',
  'SM-A556B': 'Samsung Galaxy A55',
  'SM-A346B': 'Samsung Galaxy A34',
  'SM-A256B': 'Samsung Galaxy A25',
  'SM-A156B': 'Samsung Galaxy A15',
  'SM-M346B': 'Samsung Galaxy M34',
  'SM-M556B': 'Samsung Galaxy M55',
  'SM-E346B': 'Samsung Galaxy F34',
  'SM-E556B': 'Samsung Galaxy F55',
};

export function phoneModel(): string {
  const brand = (Device.brand || '').trim();
  const model = (Device.modelName || '').trim();
  const known = MODEL_NAMES[model.toUpperCase()];
  if (known) return known;
  if (brand && model) {
    return model.toLowerCase().startsWith(brand.toLowerCase())
      ? model
      : `${brand} ${model}`;
  }
  return model || brand || 'Phone';
}

// Login wale phone ki jaankari server ko bhejna: phone ka naam,
// model aur code yahan se, IP address aur login account server
// khud pakadta hai. SQL live na ho to chup chaap fail — app par
// koi asar nahi, agle heartbeat par phir koshish hogi.
// isLogin=true sirf login/session shuru hone par, taaki
// "kab login kiya tha" sahi rahe; heartbeat par false.
export async function registerPhoneDevice(
  isLogin = false,
): Promise<void> {
  try {
    const code = await getPhoneCode();
    const [stableId, sessionHash] = await Promise.all([
      stablePhoneId(),
      sessionTokenHash(isLogin),
    ]);
    const { error } = await supabase.rpc('record_phone_device', {
      p_device_code: code,
      p_device_name: phoneName(),
      p_device_model: phoneModel(),
      p_stable_id: stableId,
      p_session_token: sessionHash,
      // Updated version auto-detect: app version + chalu
      // update ka id. Support Team ko dikhta hai ki kis phone
      // par latest update pahucha aur kis par purana hai.
      p_app_version: installedAppVersion(),
      p_update_id: Updates.updateId ?? null,
      p_runtime_version: Updates.runtimeVersion ?? null,
      p_is_login: isLogin,
    });
    if (error) {
      // Purana SQL live ho to purane tareeke se bhej do.
      await supabase.rpc('record_phone_device', {
        p_device_code: code,
        p_device_name: phoneName(),
      });
    }
  } catch {
    // Chup chaap: agle heartbeat par phir koshish hogi.
  }
}

// Logout par account hat jaye, lekin phone list se kabhi na
// jaye. Chup chaap peeche hota hai, user ko kuch nahi dikhta.
export async function markPhoneLoggedOut(): Promise<void> {
  try {
    const code = await getPhoneCode();
    await supabase.rpc('mark_phone_logged_out', {
      p_device_code: code,
    });
    // Session token phone se bhi hata do.
    await SecureStore.deleteItemAsync(PHONE_SESSION_KEY).catch(
      () => undefined,
    );
  } catch {
    // Chup chaap.
  }
}
