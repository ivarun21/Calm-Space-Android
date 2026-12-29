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
  motivationalQuoteNotificationIdKey, notificationsPrefKey,
  reminderHourKey, reminderNotificationIdKey,
} from '@/lib/accountSettings';
import { chatAliasPrefix } from '@/lib/chatAliasStorage';
import { clearCachedRole, ROLE_CACHE_KEY } from '@/lib/roleCache';
import { chatClearPrefix } from '@/lib/chatClearStorage';
import { profilePhotoStorageKey } from '@/lib/profilePhotoStorage';
import { transientToolkitKeys } from '@/lib/localDataCleanup';
import { logger } from '@/lib/logger';
import { beginIntentionalSignOut } from '@/lib/sessionBackup';
import { withNetworkTimeout } from '@/lib/networkTimeout';
import {
  beginPushLogout,
  endPushLogout,
  waitForPushRegistration,
  revokeCurrentDevicePushToken,
  cancelMotivationalQuoteSchedule,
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
  // Sirf aam logout par: role/PIN-clear/profile-complete jaise
  // non-sensitive nishan phone par rehne do, taaki agla login
  // cache se turant home khole aur pakke check peeche chalein.
  // Delete/block par ye bhi saaf hote hain (default false).
  keepLoginSpeedCache = false,
): Promise<void> {
  await Promise.all([
    ...(keepLoginSpeedCache ? [] : [clearCachedRole()]),
    clearChatCacheForUser(userId),
    clearScreenCacheForUser(userId),
    // Aam logout par skip-ke-baad wala pending naya PIN rakho;
    // delete/block par woh bhi saaf (keepLoginSpeedCache false).
    clearPrivateDataKeys(userId, keepLoginSpeedCache),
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
      motivationalQuoteNotificationIdKey(userId),
      profilePhotoStorageKey(userId),
      `blocked_users:${userId}`,
      ...(keepLoginSpeedCache ? [] : [
        `calm.pinGateClear.${userId}`,
        `calm.profileDetailsComplete.${userId}`,
        `calm.profileDetailsComplete.v2.${userId}`,
        ROLE_CACHE_KEY,
      ]),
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
// Ek hi logout ek baar chalega: do baar dabane / do screen se
// ek saath aane par wahi kaam share hoga, dusra signOut beech me
// ghus kar aadha saaf state nahi banayega.
let logoutInFlight: Promise<SessionLogoutResult> | null = null;

export function isLogoutInFlight(): boolean {
  return logoutInFlight !== null;
}

export function signOutCurrentSession(): Promise<SessionLogoutResult> {
  if (logoutInFlight) return logoutInFlight;
  const work = signOutCurrentSessionInner().finally(() => {
    if (logoutInFlight === work) logoutInFlight = null;
  });
  logoutInFlight = work;
  return work;
}

async function signOutCurrentSessionInner(): Promise<SessionLogoutResult> {
  let userId: string | null = null;
  let pushTokenRemoved = false;
  let signedOut = false;
  try {
    // Har kadam bandha hua hai: slow network par logout hamesha
    // ke liye atka na rahe, button busy state me fas na jaye.
    const { data, error } = await withNetworkTimeout(
      supabase.auth.getUser(), 10_000, 'Logout check',
    ).catch(() => ({ data: { user: null }, error: new Error('timeout') }));
    if (!error) userId = data.user?.id ?? null;
    if (!userId) {
      // Server check time par na ho to phone par save session se
      // user pehchano, warna signOut ke baad local saaf hi nahi
      // hoga aur private key phone par reh jayegi.
      const { data: sessionData } = await withNetworkTimeout(
        supabase.auth.getSession(), 5_000, 'Logout check',
      ).catch(() => ({ data: { session: null } }));
      userId = sessionData.session?.user.id ?? null;
    }

    if (userId) {
      beginPushLogout(userId);
      await withNetworkTimeout(
        waitForPushRegistration(userId), 10_000, 'Push cleanup',
      ).catch(() => undefined);
      pushTokenRemoved = await withNetworkTimeout(
        revokeCurrentDevicePushToken(userId), 15_000, 'Push cleanup',
      ).catch(() => false);

      const { data: latest, error: latestError } = await withNetworkTimeout(
        supabase.auth.getUser(), 10_000, 'Logout check',
      ).catch(() => ({ data: { user: null }, error: new Error('timeout') }));
      // Pakka dusra account dikhe tabhi roko; sirf timeout par
      // logout rokna user ko andar fasaa deta tha.
      if (!latestError && latest.user?.id && latest.user.id !== userId) {
        throw new Error('Active account changed during logout');
      }
    }

    // Pehle signOut pakka karo, phir local data saaf karo. Ulta
    // karne par signOut fail hone par bhi chat cache, private key
    // aur profile/role cache ud jaata tha aur user andar rehte
    // hue bhi apna data "Private" dekhne lagta tha.
    // Sirf is phone ka logout (Varun, 29 Dec 2026): bina scope
    // wala signOut sab phone ka session khatm kar deta tha, isliye
    // dusre phone par login/logout karte hi purana phone khud
    // logout ho jata tha. scope 'local' se 2-3 phone par wahi
    // account saath chalta hai, logout sirf yahin hota hai.
    beginIntentionalSignOut();
    const { error: signOutError } = await withNetworkTimeout(
      supabase.auth.signOut({ scope: 'local' }), 15_000, 'Sign out',
    );
    if (signOutError) throw new Error('Sign-out could not be confirmed');
    signedOut = true;

    // Logout pakka: ab is account ka saara local data saaf —
    // chat/screen cache, journal, gratitude, settings prefs,
    // private key, recovery flag, role/profile cache, aur chal
    // raha unlock bhi bekaar (clearPrivateDataKeys ke andar).
    if (userId) {
      // Logout pakka hone ke baad hi quote schedule band karo;
      // sign-out fail ho to schedule chalta rahega. Iske baad
      // clearLocalNotificationsAfterLogout baaki local schedule
      // (mood samet) bhi saaf karta hai.
      await withNetworkTimeout(
        cancelMotivationalQuoteSchedule(userId), 10_000, 'Notification cleanup',
      ).catch(() => undefined);
      await withNetworkTimeout(
        clearLocalAccountData(userId, [], true), 15_000, 'Local cleanup',
      ).catch(() => undefined);
    }

    return {
      pushTokenRemoved,
      localNotificationsCleared: await withNetworkTimeout(
        clearLocalNotificationsAfterLogout(), 10_000, 'Notification cleanup',
      ).catch(() => false),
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
