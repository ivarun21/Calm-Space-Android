import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { supabase } from '@/lib/supabase';

// Phone ka code: pehli baar app khulne par khud banta hai aur
// phone ke secure hisse me rehta hai. Ye kisi user ko kahin
// nahi dikhta — sirf Support Team ke Moderation > Phone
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

export function phoneName(): string {
  return (
    Device.deviceName ||
    Device.modelName ||
    [Device.brand, Device.modelName].filter(Boolean).join(' ') ||
    'Phone'
  );
}

// Login wale phone ki jaankari server ko bhejna: phone ka naam
// aur code yahan se, IP address aur login account server khud
// pakadta hai. SQL (20261225_phone_devices.sql) live na ho to
// chup chaap fail — app par koi asar nahi, agle heartbeat par
// phir koshish hogi.
export async function registerPhoneDevice(): Promise<void> {
  try {
    const code = await getPhoneCode();
    await supabase.rpc('record_phone_device', {
      p_device_code: code,
      p_device_name: phoneName(),
    });
  } catch {
    // Chup chaap: agle heartbeat par phir koshish hogi.
  }
}
