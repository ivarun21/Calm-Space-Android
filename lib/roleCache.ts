// Aakhri pakka account type (role) phone par save rakho.
//
// Slow network par app khulte hi role check time par pura nahi hota
// tha aur "We could not verify your account type" wala error aa
// jata tha, app wahi atak jata tha (Varun, 22 Dec 2026). Ab purana
// sahi role cache se home turant khulta hai aur fresh check peeche
// chalta rehta hai; role badla ho to guard naye panel par le jata
// hai, account delete ho gaya ho to cache saaf hokar login par
// "Your account does not exist" dikhta hai. Cache sirf usi user ke
// liye hai jiska save hua tha, dusre account par kabhi nahi lagta.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeRole, type Role } from './rbac';

export const ROLE_CACHE_KEY = 'calm_role_cache_v1';

// Ek baar padha role memory me rakho: login redirect aur guard
// dono wahi cache padhte the, do AsyncStorage round trip lagte
// the. Save/clear memory ko bhi saath badalte hain.
let memoryRole: { userId: string; type: Role } | null = null;
let memoryRead: Promise<void> | null = null;

export async function readCachedRole(userId: string): Promise<Role | null> {
  if (memoryRole?.userId === userId) return memoryRole.type;
  if (!memoryRead) {
    memoryRead = (async () => {
      try {
        const raw = await AsyncStorage.getItem(ROLE_CACHE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { userId?: unknown; type?: unknown };
        const type = normalizeRole(typeof parsed.type === 'string' ? parsed.type : null);
        if (typeof parsed.userId === 'string' && type) {
          memoryRole = { userId: parsed.userId, type };
        }
      } catch {
        // Cache na mile to fresh check chalega.
      }
    })();
  }
  await memoryRead;
  return memoryRole?.userId === userId ? memoryRole.type : null;
}

export async function saveCachedRole(userId: string, type: string | null): Promise<void> {
  try {
    const role = normalizeRole(type);
    if (!role) {
      memoryRole = null;
      memoryRead = null;
      await AsyncStorage.removeItem(ROLE_CACHE_KEY);
      return;
    }
    memoryRole = { userId, type: role };
    await AsyncStorage.setItem(ROLE_CACHE_KEY, JSON.stringify({ userId, type: role }));
  } catch {
    // Cache na save ho to bhi login nahi rukega, bas agli baar
    // fresh check ka wait hoga.
  }
}

export async function clearCachedRole(): Promise<void> {
  memoryRole = null;
  memoryRead = null;
  try {
    await AsyncStorage.removeItem(ROLE_CACHE_KEY);
  } catch {
    // ignore
  }
}
