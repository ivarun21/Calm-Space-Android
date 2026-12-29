/**
 * Home-screen notification wiring, shared by student and
 * expert homes: login ke turant baad Android notification
 * permission ka popup (ek baar), grant par immediate push
 * registration, and message-push taps (including the cold-start
 * response) routed to the chat.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePermissions } from '@/lib/useAppPermissions';
import {
  clearLastNotificationResponse,
  getLastNotificationResponse,
  cancelDailyMoodReminder,
  ensureDailyMoodReminder,
  ensureMotivationalQuoteSchedule,
  registerForPushNotificationsAsync,
  removeNotificationListeners,
  setupNotificationListeners,
} from '@/lib/notificationService';
import {
  claimNotificationResponse,
  parseMessageNotificationTarget,
} from '@/lib/notificationNavigation';
import { logger } from '@/lib/logger';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { syncSessionReminders } from '@/lib/sessionReminders';
import {
  startUnreadMessageWatcher,
  stopUnreadMessageWatcher,
} from '@/lib/unreadMessages';
import {
  markAnnouncementsSeen,
  startAnnouncementBadgeWatcher,
  stopAnnouncementBadgeWatcher,
} from '@/lib/announcementBadge';
import { clearAppBadge } from '@/lib/appBadge';

interface HomeNotificationOptions {
  userId: string | null | undefined;
  onMessageTap: (senderId: string) => void;
  onMoodTap: () => void;
  onEventTap?: (type: 'announcement' | 'booking' | 'community_post') => void;
  // Admin ke liye mood reminder nahi (Varun, 29 Dec 2026):
  // false ho to purane lage reminder bhi cancel ho jate hain.
  moodReminders?: boolean;
}

export function useHomeNotifications({
  userId,
  onMessageTap,
  onMoodTap,
  onEventTap,
  moodReminders = true,
}: HomeNotificationOptions) {
  const { requestPermission, checkPermissionStatus } = usePermissions();
  const [isRationaleVisible, setIsRationaleVisible] = useState(false);
  const rationaleShownFor = useRef<string | null>(null);
  const callbacksRef = useRef({ onMessageTap, onMoodTap, onEventTap, userId });
  // Latest callbacks render ke baad, paint se pehle ref mein rakho;
  // listener hamesha taaza callback hi bulayega.
  useLayoutEffect(() => {
    callbacksRef.current = { onMessageTap, onMoodTap, onEventTap, userId };
  });

  // Unread badge + incoming-message phone notification for the whole
  // session. Started here (every role's home) and left running while
  // the user is on other screens; stopped only on sign-out.
  useEffect(() => {
    if (userId) {
      startUnreadMessageWatcher(userId);
      // Nayi announcement bhi icon badge mein ginni hai.
      startAnnouncementBadgeWatcher(userId);
    } else {
      stopUnreadMessageWatcher();
      stopAnnouncementBadgeWatcher();
      clearAppBadge();
    }
  }, [userId]);

  useEffect(() => {
    let active = true;

    const handleResponse = (response: {
      notification: {
        request: { identifier: string; content: { data?: unknown } };
      };
    }) => {
      if (!claimNotificationResponse(response.notification.request.identifier)) {
        return;
      }
      const data = response.notification.request.content.data as
        | { type?: unknown }
        | undefined;
      if (data?.type === 'motivational_quote') {
        return;
      }
      if (data?.type === 'mood_reminder') {
        callbacksRef.current.onMoodTap();
        return;
      }
      if (data?.type === 'announcement' || data?.type === 'booking' || data?.type === 'community_post') {
        // Announcement notification khola: Home par announcement
        // dikhegi, isliye seen mark karke badge ghata do.
        if (data.type === 'announcement') {
          void markAnnouncementsSeen(callbacksRef.current.userId);
        }
        callbacksRef.current.onEventTap?.(data.type);
        return;
      }
      const target = parseMessageNotificationTarget(data);
      if (target && target.senderId !== callbacksRef.current.userId) {
        callbacksRef.current.onMessageTap(target.senderId);
      }
    };

    const init = async () => {
      const { status } = await checkPermissionStatus('notifications');
      if (!active) return;
      if (status === 'undetermined' && userId) {
        // Login ke turant baad seedha Android permission popup,
        // beech me koi modal nahi. Ek baar hi maango: mana kar de
        // to app atke nahi aur baar-baar tang bhi na kare.
        const askedKey = 'notification_permission_asked.' + userId;
        const alreadyAsked = await AsyncStorage.getItem(askedKey)
          .catch(() => null);
        if (!alreadyAsked && rationaleShownFor.current !== userId) {
          rationaleShownFor.current = userId;
          await AsyncStorage.setItem(askedKey, '1').catch(() => undefined);
          const granted = await requestPermission('notifications');
          if (granted && active) {
            void registerForPushNotificationsAsync(userId).catch(() => undefined);
            void (moodReminders ? ensureDailyMoodReminder(userId) : cancelDailyMoodReminder(userId)).catch(() => undefined);
            void ensureMotivationalQuoteSchedule(userId).catch(() => undefined);
            void syncSessionReminders(userId).catch(() => undefined);
          }
        }
      } else if (status === 'granted' && userId) {
        void registerForPushNotificationsAsync(userId).catch(() => undefined);
        void (moodReminders ? ensureDailyMoodReminder(userId) : cancelDailyMoodReminder(userId)).catch(() => undefined);
        void ensureMotivationalQuoteSchedule(userId).catch(() => undefined);
        void syncSessionReminders(userId).catch(() => undefined);
      } else {
        logger.debug('Notification permission not granted');
      }

      // Cold start: the tap that launched the app never hit the listener.
      const lastResponse = await getLastNotificationResponse();
      if (active && lastResponse) {
        handleResponse(lastResponse);
        clearLastNotificationResponse();
      }
    };
    // Permission/storage failures must not surface as an unhandled
    // rejection or leave the rationale state half-set.
    void init().catch(() => logger.warn('Notification setup could not finish'));

    const listeners = setupNotificationListeners(() => {}, handleResponse);
    return () => {
      active = false;
      removeNotificationListeners(listeners);
    };
  }, [checkPermissionStatus, requestPermission, userId, moodReminders]);

  const confirmRationale = useCallback(async () => {
    setIsRationaleVisible(false);
    const granted = await requestPermission('notifications');
    // Register right away on grant; do not wait for the next sign-in.
    if (granted && callbacksRef.current.userId) {
      void registerForPushNotificationsAsync(callbacksRef.current.userId).catch(() => undefined);
      void (moodReminders ? ensureDailyMoodReminder(callbacksRef.current.userId) : cancelDailyMoodReminder(callbacksRef.current.userId)).catch(() => undefined);
      void ensureMotivationalQuoteSchedule(callbacksRef.current.userId).catch(() => undefined);
      void syncSessionReminders(callbacksRef.current.userId).catch(() => undefined);
    }
  }, [requestPermission]);

  const cancelRationale = useCallback(() => {
    setIsRationaleVisible(false);
  }, []);

  return { isRationaleVisible, confirmRationale, cancelRationale };
}

