// App-side data maintenance (20 Dec 2026): kitna bhi data chala
// jaye, app khud apna cache limit mein rakhe — user ko kuch karna
// na pade. Login ke baad chalta hai, din mein ek baar se zyada
// nahi, aur har step best-effort hai (fail ho to app par koi asar
// nahi). Database-side purana data admin Data Cleanup + migration
// ke auto-retention se saaf hota hai; ye sirf phone ka cache hai.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image as ExpoImage } from 'expo-image';
import { pruneChatCacheForUser } from './chatMessageCache';
import { screenCachePrefix } from './screenDataCache';

export const MAINTENANCE_LAST_RUN_KEY = 'app.maintenance.v1.lastRunAt';
export const IMAGE_CACHE_LAST_CLEAR_KEY = 'app.maintenance.v1.imageCacheClearedAt';
/** Maintenance din mein ek baar se zyada nahi. */
export const MAINTENANCE_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** Image disk cache mahine mein ek baar saaf: purani photos ka
 *  cache bina limit badhta na rahe, roz re-download bhi na ho. */
export const IMAGE_CACHE_CLEAR_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
/** Screen cache ki umar screenDataCache mein 7 din hai; usse purani
 *  persisted copies phone se hata do. */
export const SCREEN_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function isMaintenanceDue(
  lastRunAt: number | null,
  now: number,
  intervalMs: number = MAINTENANCE_INTERVAL_MS,
): boolean {
  if (lastRunAt == null || !Number.isFinite(lastRunAt)) return true;
  return now - lastRunAt >= intervalMs;
}

async function readTimestamp(key: string): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Expired persisted screen-cache copies hatao (sirf is account ki). */
export async function pruneScreenCacheForUser(
  accountId: string,
  now: number = Date.now(),
): Promise<number> {
  try {
    const prefix = screenCachePrefix(accountId);
    const keys = (await AsyncStorage.getAllKeys())
      .filter((key) => key.startsWith(prefix));
    if (keys.length === 0) return 0;
    const pairs = await AsyncStorage.multiGet(keys);
    const remove = pairs
      .filter(([, raw]) => {
        try {
          const parsed = raw ? JSON.parse(raw) : null;
          return !parsed || typeof parsed.at !== 'number' ||
            now - parsed.at > SCREEN_CACHE_MAX_AGE_MS;
        } catch {
          return true;
        }
      })
      .map(([key]) => key);
    if (remove.length > 0) await AsyncStorage.multiRemove(remove);
    return remove.length;
  } catch {
    return 0;
  }
}

/**
 * Ek maintenance run: chat cache limit, screen cache expiry, aur
 * (mahine mein ek baar) image disk cache clear. Kabhi throw nahi
 * karta; login/startup ko kabhi slow nahi karta (fire-and-forget).
 */
export async function runAppMaintenance(
  accountId: string | null | undefined,
  now: number = Date.now(),
): Promise<boolean> {
  if (!accountId) return false;
  try {
    const lastRun = await readTimestamp(MAINTENANCE_LAST_RUN_KEY);
    if (!isMaintenanceDue(lastRun, now)) return false;
    // Pehle timestamp likho: beech mein app band ho jaye to bhi
    // maintenance har login par dobara nahi chalegi.
    await AsyncStorage.setItem(MAINTENANCE_LAST_RUN_KEY, String(now))
      .catch(() => undefined);
    await pruneChatCacheForUser(accountId, now).catch(() => 0);
    await pruneScreenCacheForUser(accountId, now).catch(() => 0);
    const lastImageClear = await readTimestamp(IMAGE_CACHE_LAST_CLEAR_KEY);
    if (isMaintenanceDue(lastImageClear, now, IMAGE_CACHE_CLEAR_INTERVAL_MS)) {
      await ExpoImage.clearDiskCache().catch(() => false);
      await AsyncStorage.setItem(IMAGE_CACHE_LAST_CLEAR_KEY, String(now))
        .catch(() => undefined);
    }
    return true;
  } catch {
    return false;
  }
}
