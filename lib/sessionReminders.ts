// Local session reminders: one phone notification about an hour
// before each upcoming booked session, for the student and for the
// expert/peer alike. Until now a booking only pushed at creation
// time, so nothing reminded either side when the session was near.
//
// Scheduling is reconciled on every home-screen visit: reminders for
// cancelled/moved sessions are cancelled, new ones are scheduled,
// and the stored map stops duplicates. Everything is best-effort —
// a reminder failure must never break the home screen.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeSessionTime, localDateString } from './bookingSlots';
import { notificationsPrefKey } from './accountSettings';
import { logger } from './logger';

const isExpoGo =
  Constants.appOwnership === 'expo' ||
  Constants.executionEnvironment === 'storeClient';

type NotificationsModule = typeof import('expo-notifications');

function getNotificationsModule(): NotificationsModule | null {
  if (isExpoGo) return null;
  try {
    return require('expo-notifications') as NotificationsModule;
  } catch {
    return null;
  }
}

export interface SessionReminderRow {
  id?: unknown;
  session_date?: unknown;
  session_time?: unknown;
  status?: unknown;
}

export interface PlannedSessionReminder {
  bookingId: string;
  sessionAt: Date;
  fireAt: Date;
  /** True when the session is under an hour away, so the wording
   * must not promise "in about an hour". */
  soon: boolean;
}

const REMINDER_STATUSES = new Set(['pending', 'approved', 'confirmed']);
const LEAD_MS = 60 * 60 * 1000;
const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** Closer than this, a reminder would arrive during the session. */
const MIN_GAP_MS = 10 * 60 * 1000;

/** Pure planner: which reminders should exist right now. */
export function planSessionReminders(
  rows: SessionReminderRow[],
  now: Date,
): PlannedSessionReminder[] {
  const planned: PlannedSessionReminder[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const bookingId = row.id == null ? '' : String(row.id);
    if (!bookingId || seen.has(bookingId)) continue;
    if (typeof row.status !== 'string' ||
        !REMINDER_STATUSES.has(row.status.trim().toLowerCase())) {
      continue;
    }
    if (typeof row.session_date !== 'string') continue;
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(row.session_date.trim());
    const time = normalizeSessionTime(row.session_time);
    if (!dateMatch || !time) continue;
    const [hour, minute, second] = time.split(':').map(Number);
    const sessionAt = new Date(
      Number(dateMatch[1]),
      Number(dateMatch[2]) - 1,
      Number(dateMatch[3]),
      hour,
      minute,
      second,
    );
    const gap = sessionAt.getTime() - now.getTime();
    if (gap <= MIN_GAP_MS || gap > WINDOW_MS) continue;
    seen.add(bookingId);
    const soon = gap < LEAD_MS;
    planned.push({
      bookingId,
      sessionAt,
      fireAt: soon ? new Date(now.getTime() + 60 * 1000) : new Date(sessionAt.getTime() - LEAD_MS),
      soon,
    });
  }
  return planned.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}

const reminderMapKey = (userId: string) => `session_reminders.v1.${userId}`;

interface StoredReminder {
  id: string;
  fireAt: string;
}

async function readStoredMap(userId: string): Promise<Record<string, StoredReminder>> {
  try {
    const raw = await AsyncStorage.getItem(reminderMapKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const map: Record<string, StoredReminder> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as Partial<StoredReminder> | null;
      if (entry && typeof entry.id === 'string' && typeof entry.fireAt === 'string') {
        map[key] = { id: entry.id, fireAt: entry.fireAt };
      }
    }
    return map;
  } catch {
    return {};
  }
}

/**
 * Reconcile this account's session reminders with its upcoming
 * bookings. Safe to call on every home visit; never throws.
 */
export async function syncSessionReminders(userId: string): Promise<void> {
  const Notifications = getNotificationsModule();
  if (!Notifications || !userId) return;
  try {
    if ((await AsyncStorage.getItem(notificationsPrefKey(userId))) === 'false') {
      // Notifications band hain to pehle se scheduled reminders bhi
      // cancel karo — band karne ke baad purana reminder na baje.
      const stored = await readStoredMap(userId);
      for (const entry of Object.values(stored)) {
        await Notifications.cancelScheduledNotificationAsync(entry.id).catch(
          () => undefined,
        );
      }
      await AsyncStorage.removeItem(reminderMapKey(userId)).catch(() => undefined);
      return;
    }
    const permission = (await Notifications.getPermissionsAsync()) as {
      granted: boolean;
    };
    if (!permission.granted) return;

    const now = new Date();
    const from = localDateString(now);
    const to = localDateString(new Date(now.getTime() + WINDOW_MS));
    const { supabase } = require('./supabase') as typeof import('./supabase');
    const { data, error } = await supabase
      .from('book_request')
      .select('id, session_date, session_time, status')
      .or(`student_id.eq.${userId},expert_id.eq.${userId}`)
      .gte('session_date', from)
      .lte('session_date', to)
      .order('session_date', { ascending: true })
      .limit(50);
    if (error) {
      logger.warn('Session reminders could not load bookings');
      return;
    }

    const planned = planSessionReminders(data ?? [], now);
    const stored = await readStoredMap(userId);
    const next: Record<string, StoredReminder> = {};

    if (Platform.OS === 'android' && planned.length > 0) {
      await Notifications.setNotificationChannelAsync('bookings', {
        name: 'Sessions',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#7452C2',
      });
    }

    for (const reminder of planned) {
      const existing = stored[reminder.bookingId];
      // A "soon" reminder's fire time moves on every sync; keep the
      // already-scheduled one instead of cancelling and re-adding.
      if (existing && (reminder.soon || existing.fireAt === reminder.fireAt.toISOString())) {
        next[reminder.bookingId] = existing;
        continue;
      }
      if (existing) {
        await Notifications.cancelScheduledNotificationAsync(existing.id).catch(
          () => undefined,
        );
      }
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Session reminder',
          body: reminder.soon
            ? 'Your session is coming up soon.'
            : 'Your session starts in about an hour.',
          data: { type: 'booking', bookingId: reminder.bookingId },
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: reminder.fireAt,
          channelId: 'bookings',
        },
      });
      next[reminder.bookingId] = { id, fireAt: reminder.fireAt.toISOString() };
    }

    // Cancel reminders whose booking vanished, moved out of the
    // window, or was cancelled/completed.
    for (const [bookingId, entry] of Object.entries(stored)) {
      if (!next[bookingId]) {
        await Notifications.cancelScheduledNotificationAsync(entry.id).catch(
          () => undefined,
        );
      }
    }

    await AsyncStorage.setItem(reminderMapKey(userId), JSON.stringify(next));
  } catch {
    logger.warn('Session reminders could not be synced');
  }
}
