import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { supabase } from '@/lib/supabase';

// Phone ka code: pehli baar app khulne par khud banta hai aur
// phone ke secure hisse me rehta hai. User ko kabhi pata nahi
// lagta ki phone ki detail/code gaya hai — koi message, koi
// screen nahi; ye sirf Support Team ke Moderation > Phone
// Updates tab me dikhta hai. Account badalne ya logout se code
// nahi badalta; app hatakar dobara dalne par naya code banta hai.

const PHONE_CODE_KEY = 'calm_phone_code_v1';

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

// Model ka naam, jaise "Samsung SM-S918B" ya "Apple iPhone 13 Pro".
// Phone Updates me search isi se hota hai, taaki same model ke
// kai phone account naam se alag pehchane jayen.
export function phoneModel(): string {
  const brand = (Device.brand || '').trim();
  const model = (Device.modelName || '').trim();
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
    const { error } = await supabase.rpc('record_phone_device', {
      p_device_code: code,
      p_device_name: phoneName(),
      p_device_model: phoneModel(),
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
  } catch {
    // Chup chaap.
  }
}
