import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type * as NotificationsTypes from 'expo-notifications';
import { logger } from './logger';
import { classifyMessagePushResponse, isSupportedEventPushRequest, isSupportedMessagePushRequest } from './pushRequestSafety';
import type { EventPushType , PushRequestStatus } from './pushRequestSafety';
import { shouldSuppressMessageNotification } from './notificationNavigation';
import { pushStatusReason } from './pushStatusReason';
import {
  isBadgeNotificationType,
  NOTIFICATION_CHANNELS,
} from './badgeTypes';

// Check if running in Expo Go
const isExpoGo = Constants.appOwnership === 'expo' || Constants.executionEnvironment === 'storeClient';

type NotificationsModule = typeof import('expo-notifications');

let notificationsLoad: Promise<NotificationsModule | null> | null = null;

function loadNotificationsModule(): Promise<NotificationsModule | null> {
  if (isExpoGo) {
    return Promise.resolve(null);
  }

  // Native module kisi build mein missing/mismatch ho to top-level
  // import module-load par hi throw karta tha aur app khulte hi crash
  // ho jata tha (AuthProvider is file ko startup par import karta
  // hai, error boundary use pakad hi nahi sakti). Isliye lazy load:
  // fail ho to null, notification band hona app band hone se behtar hai.
  notificationsLoad ??= import('expo-notifications').catch(() => {
    // Agli koshish par phir try ho sake.
    notificationsLoad = null;
    return null;
  });
  return notificationsLoad;
}

// Configure notification behavior only if not in Expo Go
if (!isExpoGo) {
  void loadNotificationsModule().then((Notifications) => {
  try {
  Notifications?.setNotificationHandler({
    handleNotification: async (notification) => {
      // No banner for a message from the chat already on screen, or from
      // a blocked sender. A message push while the app is open is also
      // skipped: the realtime watcher already shows one local
      // notification with the sender's name, so the push would only
      // duplicate it. Background/killed app still gets the push.
      const data = notification.request.content.data as
        | { type?: unknown; local?: unknown }
        | undefined;
      if ((data?.type === 'message' && data?.local !== true) || shouldSuppressMessageNotification(
        notification.request.content.data,
      )) {
        return {
          shouldShowAlert: false,
          shouldPlaySound: false,
          shouldSetBadge: false,
          shouldShowBanner: false,
          shouldShowList: false,
        };
      }
      return {
        shouldShowAlert: true,
        shouldPlaySound: true,
        // Icon badge sirf announcement / message / community
        // post par. Mood, motivational, session, help, SOS,
        // report, naya user, general — in par badge nahi.
        shouldSetBadge: isBadgeNotificationType(data?.type),
        shouldShowBanner: true,
        shouldShowList: true,
      };
    },
  });
  } catch {
    // Handler na lage to bhi app normal chalega, bas banner
    // ka default behaviour rahega.
  }
  });
}

export interface PushNotificationToken {
  user_id: string;
  push_token: string;
  platform: string;
  created_at?: string;
}


/** Push token save hua ya kahan ruka, Settings footer mein dikhta hai
 * taaki band-app notification na aaye to wajah phone par hi saaf ho.
 * Token khud kabhi save/dikhaya nahi jaata, sirf haalat. */
export const PUSH_STATUS_KEY = 'push-token-status';
async function recordPushStatus(status: string): Promise<void> {
  try {
    const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage');
    await AsyncStorage.setItem(PUSH_STATUS_KEY, status);
  } catch { /* haalat na likhe to bhi app normal */ }
}

const pendingRegistrations = new Map<string, Promise<string | null>>();
const registrationRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const registrationRetryActive = new Set<string>();
const loggingOutAccounts = new Set<string>();
const savedTokens = new Map<string, string>();
let lastRegisteredUserId: string | null = null;
let tokenListenerStarted = false;

/** Firebase can rotate the push token while the app stays open for days.
 * Re-register the fresh token for the signed-in account so closed-app
 * notifications keep reaching this phone. */
function watchPushTokenChanges(Notifications: NotificationsModule): void {
  if (tokenListenerStarted) return;
  if (!Notifications.addPushTokenListener) return;
  tokenListenerStarted = true;
  try {
    Notifications.addPushTokenListener(() => {
      const userId = lastRegisteredUserId;
      if (userId && !loggingOutAccounts.has(userId)) {
        void registerForPushNotificationsAsync(userId).catch(() => undefined);
      }
    });
  } catch {
    tokenListenerStarted = false;
  }
}

/** Stop new registrations while logout is revoking this account's device token. */
export function beginPushLogout(userId: string): void {
  loggingOutAccounts.add(userId);
  const retryTimer = registrationRetryTimers.get(userId);
  if (retryTimer) clearTimeout(retryTimer);
  registrationRetryTimers.delete(userId);
  registrationRetryActive.delete(userId);
  if (lastRegisteredUserId === userId) lastRegisteredUserId = null;
}

export function endPushLogout(userId: string): void {
  loggingOutAccounts.delete(userId);
}

/** A registration started before logout must settle before revocation. */
export async function waitForPushRegistration(userId: string): Promise<void> {
  const pending = pendingRegistrations.get(userId);
  if (pending) await pending;
}

/** Deduplicate simultaneous registrations for the same authenticated account. */
export function registerForPushNotificationsAsync(userId: string): Promise<string | null> {
  if (!userId || loggingOutAccounts.has(userId)) return Promise.resolve(null);
  const ongoing = pendingRegistrations.get(userId);
  if (ongoing) return ongoing;
  const job = registerPushToken(userId).then((token) => {
    // Login ke turant baad session/permission taiyaar na ho to
    // pehli koshish ruk jaati thi aur Expert/Admin/Peer account
    // ka token save hi nahi hota tha. Peeche se do baar aur
    // koshish karo; logout ho gaya ho to ruk jao.
    if (!token && !loggingOutAccounts.has(userId) &&
        !registrationRetryTimers.has(userId) &&
        !registrationRetryActive.has(userId)) {
      registrationRetryActive.add(userId);
      let tries = 0;
      const retry = () => {
        registrationRetryTimers.delete(userId);
        if (loggingOutAccounts.has(userId)) { registrationRetryActive.delete(userId); return; }
        void registerForPushNotificationsAsync(userId)
          .then((saved) => {
            tries += 1;
            if (!saved && tries < 2 && !loggingOutAccounts.has(userId)) {
              const timer = setTimeout(retry, 15000);
              (timer as { unref?: () => void }).unref?.();
              registrationRetryTimers.set(userId, timer);
            } else {
              registrationRetryActive.delete(userId);
            }
          })
          .catch(() => undefined);
      };
      const timer = setTimeout(retry, 5000);
      (timer as { unref?: () => void }).unref?.();
      registrationRetryTimers.set(userId, timer);
    }
    return token;
  });
  pendingRegistrations.set(userId, job);
  const release = () => {
    if (pendingRegistrations.get(userId) === job) pendingRegistrations.delete(userId);
  };
  // Both branches settle the cleanup promise, even if the native module
  // unexpectedly rejects. Do not create an unhandled rejected finally() chain.
  void job.then(release, release);
  return job;
}

/** Register for push notifications and persist only to the verified account. */
async function registerPushToken(userId: string): Promise<string | null> {
  let token: string | null = null;
  const Notifications = await loadNotificationsModule();

  try {
    // Skip push notifications in Expo Go since they're not supported in SDK 53+
    if (!Notifications) {
      await recordPushStatus(
        `Notifications setup pending (${isExpoGo ? 'Expo Go' : 'module missing'})`,
      );
      logger.info('Push notifications are not available in Expo Go. Use a development build for full functionality.');
      return null;
    }

    // Android 13+ requires a notification channel before permissions/token checks.
    // Keep the channel configuration consistent with our default push channel.
    // Configure notification channel for Android
    if (Platform.OS === 'android') {
      // Icon dot/number sirf messages/announcements/community
      // channel par (showBadge true); baaki sab par false.
      // Bina-badge wale channel naye _v2 id par hain kyunki
      // phone par bane purane channel ka showBadge code se
      // nahi badalta (lib/badgeTypes.ts dekho).
      for (const channel of NOTIFICATION_CHANNELS) {
        await Notifications.setNotificationChannelAsync(channel.id, {
          name: channel.name,
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#7452C2',
          showBadge: channel.showBadge,
        });
      }
      // Purane channel (bookings/reminders/admin/sos/...)
      // jaan-boojh kar delete nahi kiye: server ka purana
      // version abhi unhi channel id par bhejta hai, aur
      // channel na mile to band-app SOS/help notification
      // dikhna hi band ho sakta hai. Server naya channel id
      // istemal karne lage to purane channel khaali pad
      // jaayenge; badge niyam naye _v2 channel par hi lagega.
    }

    // Permission na mili ho aur phone dobara poochne de to yahin
    // maang lo. Pehle sirf check hota tha: ek baar popup miss/mana
    // ho jaye to token kabhi save nahi hota tha aur open/band
    // dono haalat mein notification nahi aata tha.
    let permissionStatus = await Notifications.getPermissionsAsync() as {
      granted: boolean; status?: string; canAskAgain?: boolean;
    };
    if (!permissionStatus.granted && permissionStatus.canAskAgain !== false) {
      permissionStatus = await Notifications.requestPermissionsAsync() as {
        granted: boolean; status?: string; canAskAgain?: boolean;
      };
    }
    if (!permissionStatus.granted) {
      await recordPushStatus('Notifications off');
      logger.info('Push notification permission not granted. Skipping token registration.');
      return null;
    }

    // Direct Firebase: device ka apna FCM token save hota hai,
    // Expo push service istemal nahi hoti (Expo credentials/
    // keystore ki zaroorat nahi). Android par token type
    // 'android' aata hai (kuch version 'fcm' bhi dete hain),
    // data hi asal FCM token hota hai; google-services.json
    // build mein hona chahiye. 27 Dec 2026 ko sirf 'fcm'
    // maan-ne se token save hi nahi ho raha tha.
    // Pehli koshish kabhi-kabhi Firebase taiyaar hone se pehle
    // fail ho jaati hai; teen koshish karo, warna token kabhi
    // save nahi hota aur band-app notification nahi aata.
    let deviceToken: Awaited<ReturnType<typeof Notifications.getDevicePushTokenAsync>> | null = null;
    let lastTokenError: unknown = null;
    for (let attempt = 0; attempt < 3 && !deviceToken; attempt += 1) {
      try {
        deviceToken = await Notifications.getDevicePushTokenAsync();
      } catch (error) {
        // Asal wajah phenko mat: Settings line mein wahi dikhegi,
        // warna har baar sirf "setup pending" par atke rahenge.
        lastTokenError = error;
        if (attempt < 2) await new Promise((r) => setTimeout(r, 2000));
      }
    }
    if (!deviceToken) {
      await recordPushStatus(
        `Notifications setup pending (${pushStatusReason(lastTokenError)})`,
      );
      return null;
    }
    if (Platform.OS === 'android' &&
        deviceToken.type !== 'android' && deviceToken.type !== 'fcm') {
      await recordPushStatus(
        `Notifications setup pending (token type ${deviceToken.type})`,
      );
      logger.warn('Device push token is not an FCM token');
      return null;
    }
    token = typeof deviceToken.data === 'string' ? deviceToken.data : null;
    if (!token) {
      await recordPushStatus('Notifications setup pending (empty token)');
      return null;
    }

    logger.info('Push token obtained successfully');

    // Never register a token for an account that has already signed out or
    // switched during the async permission / token flow.
    const { supabase } = await import('./supabase');
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || authData.user?.id !== userId || loggingOutAccounts.has(userId)) {
      // Session jaanch fail ho to wajah likho; account badal gaya
      // ho to naye account ki registration haalat khud likhegi.
      if (authError) {
        await recordPushStatus('Notifications save failed (session check)');
      }
      return null;
    }

    // Save token to Supabase only for the authenticated account.
    const { error: dbError } = await supabase
      .from('push_tokens')
      .upsert(
        { user_id: userId, push_token: token, platform: Platform.OS },
        { onConflict: 'user_id,push_token' },
      );

    if (dbError) {
      await recordPushStatus(
        `Notifications save failed (${pushStatusReason(dbError)})`,
      );
      logger.warn('Failed to persist push token');
      return null;
    }
    savedTokens.set(userId, token);
    lastRegisteredUserId = userId;
    watchPushTokenChanges(Notifications);
    await recordPushStatus('Notifications on');
    logger.info('Push token persisted to database');

  } catch (error) {
    await recordPushStatus(
      `Notifications setup pending (${pushStatusReason(error)})`,
    );
    logger.warn('Push registration failed');
    return null;
  }

  return token;
}

/**
 * Revoke only this device's FCM token for the authenticated account. A failed
 * or unconfirmed DELETE is never presented as successful revocation.
 * Database RLS must enforce user_id = auth.uid() for both reads and deletes.
 */
export async function revokeCurrentDevicePushToken(userId: string): Promise<boolean> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications) return true; // No native push token exists in Expo Go.
  if (!userId) return false;
  try {
    const { supabase } = await import('./supabase');
    // Pehchan phone par save session se: server check (getUser)
    // logout ko do baar network par rokta tha. Token delete par
    // server apni jaanch waise bhi karta hai.
    const { data: identity } = await supabase.auth.getSession();
    if (identity.session?.user.id !== userId) return false;

    let token = savedTokens.get(userId);
    if (!token) {
      const permission = await Notifications.getPermissionsAsync() as { granted: boolean };
      if (!permission.granted) return false;
      // Pehli koshish kabhi-kabhi Firebase taiyaar hone se pehle
    // fail ho jaati hai; teen koshish karo, warna token kabhi
    // save nahi hota aur band-app notification nahi aata.
    let deviceToken: Awaited<ReturnType<typeof Notifications.getDevicePushTokenAsync>> | null = null;
    for (let attempt = 0; attempt < 3 && !deviceToken; attempt += 1) {
      try {
        deviceToken = await Notifications.getDevicePushTokenAsync();
      } catch {
        if (attempt < 2) await new Promise((r) => setTimeout(r, 2000));
      }
    }
    if (!deviceToken) return null;
      token = typeof deviceToken.data === 'string' ? deviceToken.data : undefined;
    }
    if (!token) return false;
    const { data: latest } = await supabase.auth.getSession();
    if (latest.session?.user.id !== userId) return false;

    const { data: removed, error } = await supabase.from('push_tokens')
      .delete()
      .eq('user_id', userId)
      .eq('push_token', token)
      .select('user_id, push_token')
      .maybeSingle();
    if (error || removed?.user_id !== userId || removed?.push_token !== token) {
      logger.warn('Current device push-token revocation was not confirmed');
      return false;
    }
    savedTokens.delete(userId);
    return true;
  } catch {
    logger.warn('Current device push-token revocation failed');
    return false;
  }
}

/** Remove displayed and scheduled account-specific local notifications after
 * a confirmed sign-out. Never cancel them while the account is still signed in.
 */
export async function clearLocalNotificationsAfterLogout(): Promise<boolean> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications) return true;
  let allCleared = true;
  for (const clear of [
    () => Notifications.dismissAllNotificationsAsync(),
    () => Notifications.cancelAllScheduledNotificationsAsync(),
    ...(Platform.OS === 'web' ? [] : [() => Notifications.setBadgeCountAsync(0)]),
  ]) {
    try {
      await clear();
    } catch {
      allCleared = false;
    }
  }
  if (!allCleared) logger.warn('Some local notifications could not be cleared');
  return allCleared;
}

/**
 * Send a local notification (appears immediately)
 */
export async function sendLocalNotification(
  title: string,
  body: string,
  data?: any
) {
  // Skip local notifications in Expo Go to avoid warnings
  if (isExpoGo) {
    logger.debug('Local notification skipped in Expo Go');
    return;
  }

  const Notifications = await loadNotificationsModule();

  if (!Notifications) {
    return;
  }

  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: data || {},
      sound: true,
      // Aam local notification icon badge nahi badhayegi.
      badge: 0,
    },
    // General channel (showBadge false) par bhejo, warna
    // default channel icon par dot la dega.
    trigger: Platform.OS === 'android'
      ? { channelId: 'general_v2' }
      : null,
  });
}

/**
 * Phone ke app-icon badge par kul number lagao. Kul ginti
 * lib/appBadge.ts banata hai (message + community +
 * announcement); ye function sirf phone par lagata hai.
 */
export async function syncAppBadgeCount(count: number): Promise<void> {
  // Web badge (badgin) rewrites document.title and throws on
  // navigation; the badge is a phone app-icon feature only.
  if (Platform.OS === 'web') return;
  const Notifications = await loadNotificationsModule();
  if (!Notifications) return;
  try {
    await Notifications.setBadgeCountAsync(
      Number.isFinite(count) && count > 0 ? Math.floor(count) : 0,
    );
  } catch {
    // Badge is decoration; never break the message flow for it.
  }
}

/**
 * Local notification for a message that arrived while the app is
 * running (open or background). Lands in the phone's notification
 * centre on the Messages channel; tapping it carries the sender id
 * so the home screens route straight into that chat. The body stays
 * private-safe: no message text on the lock screen.
 */
export async function showIncomingMessageNotification(input: {
  senderId: string;
  senderName: string;
  badge: number;
}): Promise<void> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications) return;
  try {
    const permission = await Notifications.getPermissionsAsync() as { granted: boolean };
    if (!permission.granted) return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('messages', {
        name: 'Messages',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#7452C2',
        showBadge: true,
      });
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title: input.senderName,
        body: 'Sent you a message',
        data: { type: 'message', senderId: input.senderId, local: true },
        sound: true,
        badge: Number.isFinite(input.badge) && input.badge > 0
          ? Math.floor(input.badge)
          : undefined,
      },
      trigger: Platform.OS === 'android'
        ? { channelId: 'messages' }
        : null,
    });
  } catch {
    logger.warn('Incoming message notification could not be shown');
  }
}

/**
 * Request a one-to-one new-message push. Only 'accepted' means Expo took
 * responsibility for a ticket, not that the device received the notification.
 * The server independently checks authenticated sender and stored message.
 */
export async function sendPushNotificationToUsers(
  userIds: string[],
  _title: string,
  _body: string,
  data?: unknown,
): Promise<PushRequestStatus> {
  if (!isSupportedMessagePushRequest(userIds, data)) {
    logger.warn('Unsupported push request; one-to-one saved messages only');
    return 'rejected';
  }
  // Ek koshish par band-app notification ruk jaata tha: server
  // ek pal ke liye mana kare ya jawab na mile to dobara koshish
  // hi nahi hoti thi. Do koshish karo; server dedupe sirf
  // accept hone par kharch karta hai, isliye duplicate nahi banta.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { supabase } = await import('./supabase');
      // Do not transmit caller-supplied message text/title to an API that
      // intentionally ignores them. It uses a fixed private-safe preview.
      const { data: result, error } = await supabase.functions.invoke('send-push', {
        body: { userIds, data },
      });
      if (!error) {
        const status = classifyMessagePushResponse(result);
        if (status === 'accepted') {
          logger.info('Message push accepted by server; delivery not confirmed');
          return status;
        }
        if (status === 'no_registered_tokens') {
          logger.info('Recipient has no registered push devices');
          return status;
        }
      }
      logger.warn('Message push request was not accepted by the server');
    } catch {
      logger.warn('Message push request unavailable');
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 2500));
  }
  return 'rejected';
}

/** Event push (announcement/booking/help/SOS/report/new user).
 * Only the row id travels; the server
 * verifies the row, the actor and resolves recipients itself. */
export async function requestEventPush(
  type: EventPushType,
  id: string,
): Promise<PushRequestStatus> {
  if (!isSupportedEventPushRequest({ type, id })) return 'rejected';
  try {
    const { supabase } = await import('./supabase');
    const { data: result, error } = await supabase.functions.invoke('send-push', {
      body: { data: { type, id } },
    });
    if (error) return 'rejected';
    return classifyMessagePushResponse(result);
  } catch {
    return 'rejected';
  }
}

/** Mood reminder by-default 6 slots par: subah 8, 11, dopahar 2,
 * shaam 4, 6 aur raat 8 baje (9 se pehle). User ko kuch set nahi
 * karna, setting bhi nahi hai. Local schedule hai, isliye app
 * band ho tab bhi har slot par notification aata hai. */
// Ek user ke liye ek hi schedule kaam ek baar: AuthProvider aur
// Home dono ek saath bulate the, dono ko purana schedule nahi
// milta tha aur 6 ki jagah 12 reminder ban jaate the.
const moodReminderInFlight = new Map<string, Promise<void>>();

export function ensureDailyMoodReminder(userId: string): Promise<void> {
  if (!userId) return Promise.resolve();
  const running = moodReminderInFlight.get(userId);
  if (running) return running;
  const work = ensureDailyMoodReminderInner(userId).finally(() => {
    if (moodReminderInFlight.get(userId) === work) {
      moodReminderInFlight.delete(userId);
    }
  });
  moodReminderInFlight.set(userId, work);
  return work;
}

async function ensureDailyMoodReminderInner(userId: string): Promise<void> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications || !userId) return;
  try {
    const { default: AsyncStorage } =
      await import('@react-native-async-storage/async-storage');
    const { REMINDER_HOURS, reminderNotificationIdKey } =
      await import('./accountSettings');
    const permission = await Notifications.getPermissionsAsync() as { granted: boolean };
    if (!permission.granted) return;
    // Pehle se saare 6 slot schedule hon to dobara mat banao.
    const stored = await AsyncStorage.getItem(reminderNotificationIdKey(userId));
    let storedIds: string[] = [];
    try {
      const parsed = stored ? JSON.parse(stored) : [];
      storedIds = Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
    } catch {
      storedIds = stored ? [stored] : [];
    }
    // Phone par pehle se lage saare mood reminder dekho: duplicate
    // schedule (purani race se bane) yahin saaf honge, chahe unke
    // id save wali list me hon ya na hon.
    let scheduled: {
      identifier: string;
      content?: { data?: unknown };
      trigger?: { channelId?: unknown } | null;
    }[] = [];
    try {
      scheduled = await Notifications.getAllScheduledNotificationsAsync() as typeof scheduled;
    } catch {
      scheduled = [];
    }
    const moodScheduled = scheduled.filter((n) =>
      (n.content?.data as { type?: unknown } | undefined)?.type === 'mood_reminder');
    if (storedIds.length === REMINDER_HOURS.length) {
      const live = new Set(scheduled.map((n) => n.identifier));
      // Purane 'reminders' channel par lage reminder icon par
      // dot laate the; woh schedule naye bina-badge channel
      // par dobara banna chahiye, isliye early return sirf
      // tab jab saare reminder naye channel par hon.
      const onBadgeFreeChannel = Platform.OS !== 'android' ||
        moodScheduled.every((n) => n.trigger?.channelId === 'reminders_v2');
      if (onBadgeFreeChannel && storedIds.every((id) => live.has(id))) {
        // Sahi 6 lage hain; unke alawa jo duplicate hain hata do.
        for (const extra of moodScheduled) {
          if (!storedIds.includes(extra.identifier)) {
            await Notifications.cancelScheduledNotificationAsync(extra.identifier)
              .catch(() => undefined);
          }
        }
        return;
      }
    }
    // Purana ek-slot wala, aadha ya duplicate schedule saaf karke
    // 6 naye lagao.
    const cancelIds = new Set([
      ...storedIds,
      ...moodScheduled.map((n) => n.identifier),
    ]);
    for (const id of cancelIds) {
      await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
    }
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('reminders_v2', {
        name: 'Reminders',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#7452C2',
        showBadge: false,
      });
    }
    const ids: string[] = [];
    for (const hour of REMINDER_HOURS) {
      ids.push(await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Mood check-in',
          body: 'How are you feeling right now?',
          data: { type: 'mood_reminder', userId },
          sound: true,
          // Mood reminder icon badge nahi badhayega.
          badge: 0,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour,
          minute: 0,
          channelId: 'reminders_v2',
        },
      }));
    }
    await AsyncStorage.setItem(reminderNotificationIdKey(userId), JSON.stringify(ids));
  } catch {
    logger.warn('Daily mood reminder could not be scheduled');
  }
}

/** Cancel saare mood reminder slots (logout par). */
export async function cancelDailyMoodReminder(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const { default: AsyncStorage } =
      await import('@react-native-async-storage/async-storage');
    const { reminderNotificationIdKey } = await import('./accountSettings');
    const stored = await AsyncStorage.getItem(reminderNotificationIdKey(userId));
    let ids: string[] = stored ? [stored] : [];
    try {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) ids = parsed.filter((id) => typeof id === 'string');
    } catch {
      // Purana ek id wala format.
    }
    const Notifications = await loadNotificationsModule();
    if (Notifications) {
      // Save list ke alawa phone par lage saare mood reminder bhi
      // hatao (purani duplicate race wale bhi), warna Admin ko
      // reminder aata rahega.
      try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync() as {
          identifier: string; content?: { data?: unknown };
        }[];
        for (const n of scheduled) {
          if ((n.content?.data as { type?: unknown } | undefined)?.type === 'mood_reminder'
            && !ids.includes(n.identifier)) ids.push(n.identifier);
        }
      } catch { /* list na mile to save wale ids hi cancel honge */ }
      for (const id of ids) {
        await Notifications.cancelScheduledNotificationAsync(id);
      }
    }
    await AsyncStorage.removeItem(reminderNotificationIdKey(userId));
    return true;
  } catch {
    logger.warn('Daily mood reminder could not be cancelled');
    return false;
  }
}

/** Motivational quotes (Varun, 26 Dec 2026): sab roles ke liye
 * 5:00 Good Morning, 9/12/15/18 quote, 21:30 Good Night, 4 din
 * cycle repeat. Local DATE schedule hai, isliye app band ho tab
 * bhi lage hue slot par notification aata hai. 4 din cycle DAILY
 * trigger se nahi banta, isliye aage ka window (Android 14 din,
 * iOS 7 din - wahan pending notification ki 64 wali seema hai)
 * har login/home visit par phir bhar diya jaata hai. Mood ke 6
 * reminder se bilkul alag type/channel/storage key hai, isliye
 * ye schedule mood wale ko nahi todta. */
const motivationalQuoteInFlight = new Map<string, Promise<void>>();

export function ensureMotivationalQuoteSchedule(userId: string): Promise<void> {
  if (!userId) return Promise.resolve();
  const running = motivationalQuoteInFlight.get(userId);
  if (running) return running;
  const work = ensureMotivationalQuoteScheduleInner(userId).finally(() => {
    if (motivationalQuoteInFlight.get(userId) === work) {
      motivationalQuoteInFlight.delete(userId);
    }
  });
  motivationalQuoteInFlight.set(userId, work);
  return work;
}

async function ensureMotivationalQuoteScheduleInner(userId: string): Promise<void> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications || !userId) return;
  try {
    const { default: AsyncStorage } =
      await import('@react-native-async-storage/async-storage');
    const { motivationalQuoteNotificationIdKey } =
      await import('./accountSettings');
    const { planMotivationalQuotes } = await import('./motivationalQuotes');
    const permission = await Notifications.getPermissionsAsync() as { granted: boolean };
    if (!permission.granted) return;
    const planned = planMotivationalQuotes(
      new Date(), Platform.OS === 'ios' ? 7 : 14,
    );
    const desired = new Map(planned.map((entry) => [entry.slotKey, entry]));
    // Phone par lage saare quote slot dekho: sahi slot rakho,
    // duplicate/purane/dusre account ke slot hata do, sirf
    // missing slot naye lagao. Isi se duplicate nahi banta,
    // chahe AuthProvider aur Home ek saath bula lein.
    let scheduled: {
      identifier: string;
      content?: { data?: unknown };
      trigger?: { channelId?: unknown } | null;
    }[] = [];
    try {
      scheduled = await Notifications.getAllScheduledNotificationsAsync() as typeof scheduled;
    } catch {
      scheduled = [];
    }
    const keptIds: string[] = [];
    const keptSlotKeys = new Set<string>();
    for (const item of scheduled) {
      const data = item.content?.data as
        | { type?: unknown; userId?: unknown; slotKey?: unknown }
        | undefined;
      if (data?.type !== 'motivational_quote') continue;
      const slotKey = typeof data.slotKey === 'string' ? data.slotKey : '';
      // Purane 'motivational' channel wala slot icon par dot
      // laata tha; use rakho mat, naye bina-badge channel par
      // dobara banega.
      const onBadgeFreeChannel = Platform.OS !== 'android' ||
        item.trigger?.channelId === 'motivational_v2';
      if (onBadgeFreeChannel && data.userId === userId && desired.has(slotKey) && !keptSlotKeys.has(slotKey)) {
        keptSlotKeys.add(slotKey);
        keptIds.push(item.identifier);
      } else {
        await Notifications.cancelScheduledNotificationAsync(item.identifier)
          .catch(() => undefined);
      }
    }
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('motivational_v2', {
        name: 'Motivational quotes',
        importance: Notifications.AndroidImportance.DEFAULT,
        vibrationPattern: [0, 250],
        lightColor: '#7452C2',
        showBadge: false,
      });
    }
    const ids = [...keptIds];
    for (const entry of planned) {
      if (keptSlotKeys.has(entry.slotKey)) continue;
      ids.push(await Notifications.scheduleNotificationAsync({
        content: {
          title: entry.title,
          body: entry.body,
          data: {
            type: 'motivational_quote',
            userId,
            slotKey: entry.slotKey,
            cycleDay: entry.cycleDay,
            kind: entry.kind,
          },
          sound: true,
          // Motivational quote icon badge nahi badhayega.
          badge: 0,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: entry.fireAt,
          channelId: 'motivational_v2',
        },
      }));
    }
    await AsyncStorage.setItem(
      motivationalQuoteNotificationIdKey(userId), JSON.stringify(ids),
    );
  } catch {
    logger.warn('Motivational quote schedule could not be set');
  }
}

/** Cancel saare motivational quote slot (logout par). Mood
 * reminder aur baaki schedule isse nahi chhute. */
export async function cancelMotivationalQuoteSchedule(
  userId: string,
): Promise<boolean> {
  if (!userId) return false;
  try {
    const { default: AsyncStorage } =
      await import('@react-native-async-storage/async-storage');
    const { motivationalQuoteNotificationIdKey } =
      await import('./accountSettings');
    const stored = await AsyncStorage.getItem(
      motivationalQuoteNotificationIdKey(userId),
    );
    let ids: string[] = [];
    try {
      const parsed = stored ? JSON.parse(stored) : [];
      ids = Array.isArray(parsed)
        ? parsed.filter((id) => typeof id === 'string')
        : [];
    } catch {
      ids = [];
    }
    const Notifications = await loadNotificationsModule();
    if (Notifications) {
      // Save id ke alawa phone par lage is account ke quote slot
      // bhi hatao, chahe unke id save list mein hon ya na hon.
      try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        for (const item of scheduled) {
          const data = item.content?.data as
            | { type?: unknown; userId?: unknown }
            | undefined;
          if (data?.type === 'motivational_quote' && data.userId === userId
            && !ids.includes(item.identifier)) {
            ids.push(item.identifier);
          }
        }
      } catch {
        // Save id wali list se cancel phir bhi hoga.
      }
      for (const id of ids) {
        await Notifications.cancelScheduledNotificationAsync(id)
          .catch(() => undefined);
      }
    }
    await AsyncStorage.removeItem(motivationalQuoteNotificationIdKey(userId));
    return true;
  } catch {
    logger.warn('Motivational quote schedule could not be cancelled');
    return false;
  }
}

/**
 * Setup notification listeners
 */
export function setupNotificationListeners(
  onNotificationReceived?: (notification: NotificationsTypes.Notification) => void,
  onNotificationResponse?: (response: NotificationsTypes.NotificationResponse) => void
) {
  let receivedSubscription: NotificationsTypes.Subscription | null = null;
  let responseSubscription: NotificationsTypes.Subscription | null = null;
  let removed = false;

  // Module lazy load hota hai, listener load hote hi lag jaata hai.
  // Cold-start tap getLastNotificationResponse se milta hai, isliye
  // is chhoti der mein koi tap kho nahi jaata.
  void loadNotificationsModule().then((Notifications) => {
    if (!Notifications || removed) return;

    // Notification received while app is foregrounded
    receivedSubscription = Notifications.addNotificationReceivedListener(
      (notification) => {
        logger.debug('Notification received');
        onNotificationReceived?.(notification);
      }
    );

    // User tapped on notification
    responseSubscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        logger.debug('Notification tapped');
        onNotificationResponse?.(response);
      }
    );
  });

  return {
    receivedSubscription: {
      remove: () => {
        removed = true;
        receivedSubscription?.remove();
      },
    } as NotificationsTypes.Subscription,
    responseSubscription: {
      remove: () => {
        removed = true;
        responseSubscription?.remove();
      },
    } as NotificationsTypes.Subscription,
  };
}

/**
 * Remove notification listeners
 */
export function removeNotificationListeners(subscriptions: {
  receivedSubscription: NotificationsTypes.Subscription;
  responseSubscription: NotificationsTypes.Subscription;
}) {
  subscriptions.receivedSubscription.remove();
  subscriptions.responseSubscription.remove();
}

/**
 * The notification response that cold-started the app, if any. Home
 * screens check this on mount so a push tap still opens the chat when
 * the tap listener was not registered yet.
 */
export async function getLastNotificationResponse(): Promise<
  NotificationsTypes.NotificationResponse | null
> {
  const Notifications = await loadNotificationsModule();
  if (!Notifications) return null;
  try {
    return await Notifications.getLastNotificationResponseAsync();
  } catch {
    return null;
  }
}

/** Clear the stored cold-start response once it has been handled. */
export function clearLastNotificationResponse(): void {
  void loadNotificationsModule().then((Notifications) => {
    try {
      Notifications?.clearLastNotificationResponse();
    } catch {
      // Older native builds: the in-session claim set still dedupes.
    }
  });
}

