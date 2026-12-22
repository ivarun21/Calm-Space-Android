import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { clearChatCacheForUser } from '@/lib/chatMessageCache';
import { clearScreenCacheForUser } from '@/lib/screenDataCache';
import { clearPrivateDataKeys } from '@/lib/privateData';
import {
  journalEntriesKey, journalStorageKeys, LEGACY_JOURNAL_KEYS,
  toolkitGratitudeKey,
} from '@/lib/journalStorage';
import {
  notificationsPrefKey, reminderHourKey, reminderNotificationIdKey,
} from '@/lib/accountSettings';
import { chatAliasPrefix } from '@/lib/chatAliasStorage';
import { ROLE_CACHE_KEY } from '@/lib/roleCache';
import { chatClearPrefix } from '@/lib/chatClearStorage';
import { profilePhotoStorageKey } from '@/lib/profilePhotoStorage';
import { transientToolkitKeys } from '@/lib/localDataCleanup';
import { logger } from '@/lib/logger';
import {
  beginPushLogout,
  endPushLogout,
  waitForPushRegistration,
  revokeCurrentDevicePushToken,
  clearLocalNotificationsAfterLogout,
  registerForPushNotificationsAsync,
} from '@/lib/notificationService';


/**
 * Remove every local trace of one account from this device: chat
 * and screen caches (memory + storage), journal and gratitude
 * copies, settings preferences, chat aliases/clear markers, block
 * list, profile-photo choice, mood-prompt markers, legacy unscoped
 * journal keys, transient toolkit leftovers, and the private key
 * (SecureStore + in-memory key caches). Used on logout, account
 * deletion, admin block and MFA sign-out so no path leaves private
 * data behind for the next account on the device.
 *
 * The admin-blocked notice key is deliberately NOT cleared here:
 * AuthProvider sets it right before signing a blocked user out and
 * the login screen consumes it. extraKeys lets delete flows add
 * registration-number-keyed legacy entries.
 */
export async function clearLocalAccountData(
  userId: string,
  extraKeys: readonly string[] = [],
): Promise<void> {
  await Promise.all([
    clearChatCacheForUser(userId),
    clearScreenCacheForUser(userId),
    clearPrivateDataKeys(userId),
  ]);
  try {
    const savedKeys = await AsyncStorage.getAllKeys();
    const prefixes = [
      chatAliasPrefix(userId),
      chatClearPrefix(userId),
      `settings.v1.${userId}.`,
      `journal.v2.${userId}.`,
      `journal.v3.${userId}.`,
      `gratitude.v2.${userId}.`,
    ];
    const keys = new Set<string>([
      ...journalStorageKeys(userId),
      journalEntriesKey(userId),
      toolkitGratitudeKey(userId),
      notificationsPrefKey(userId),
      reminderHourKey(userId),
      reminderNotificationIdKey(userId),
      profilePhotoStorageKey(userId),
      `blocked_users:${userId}`,
      ROLE_CACHE_KEY,
      `mood_prompt_handled:${userId}`,
      `auto_slots_cleared:${userId}`,
      ...LEGACY_JOURNAL_KEYS,
      'adminUser',
      ...transientToolkitKeys(savedKeys),
      ...savedKeys.filter((key) => prefixes.some((prefix) => key.startsWith(prefix))),
      ...extraKeys,
    ]);
    if (keys.size > 0) await AsyncStorage.multiRemove([...keys]);
  } catch {
    // Best effort: caches above are already cleared; a storage
    // failure must never block sign-out or account deletion.
    logger.warn('Local account data cleanup incomplete');
  }
}

export interface SessionLogoutResult {
  pushTokenRemoved: boolean;
  localNotificationsCleared: boolean;
}

/** Logout must remain possible if push cleanup is unavailable; report that
 * unverified cleanup separately. It is not proof that remote token rows have
 * been revoked without the required Supabase RLS policy.
 */
export async function signOutCurrentSession(): Promise<SessionLogoutResult> {
  let userId: string | null = null;
  let pushTokenRemoved = false;
  let signedOut = false;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error) userId = data.user?.id ?? null;

    if (userId) {
      beginPushLogout(userId);
      await waitForPushRegistration(userId);
      pushTokenRemoved = await revokeCurrentDevicePushToken(userId);

      const { data: latest, error: latestError } = await supabase.auth.getUser();
      if (latestError || latest.user?.id !== userId) {
        throw new Error('Active account changed during logout');
      }
    }

    // Logout par is account ka saara local data saaf: chat/screen
    // cache, journal, gratitude, settings prefs, private key.
    if (userId) await clearLocalAccountData(userId);

    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw new Error('Sign-out could not be confirmed');
    signedOut = true;

    return {
      pushTokenRemoved,
      localNotificationsCleared: await clearLocalNotificationsAfterLogout(),
    };
  } finally {
    if (userId) {
      endPushLogout(userId);
      // If the server could not sign out, do not leave a successfully revoked
      // device permanently unregistered while the account remains active.
      if (!signedOut && pushTokenRemoved) {
        // Best-effort re-register; a failure here must never mask
        // the sign-out result/error this finally is unwinding.
        try {
          void registerForPushNotificationsAsync(userId)?.catch(() => undefined);
        } catch {
          // Ignored: the account stays signed in either way.
        }
      }
    }
  }
}
