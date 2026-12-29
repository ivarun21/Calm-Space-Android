/**
 * Nayi announcement ki ginti app icon badge ke liye.
 *
 * Community badge ki tarah last-seen time AsyncStorage mein
 * rehta hai: pehli baar purani announcement nahi ginni, uske
 * baad ki nayi announcement ginni hain, aur Home par
 * announcement dekhte hi (student card / expert-admin sheet)
 * seen mark hokar ginti saaf ho jaati hai. Apni bheji hui
 * announcement kabhi nahi ginni.
 */
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import {
  audiencesForProfile,
  isConsultationCompletedMessage,
} from './announcements';
import { setAppBadgePart } from './appBadge';
import {
  shouldCatchUp,
  shouldRetry,
  subscribeWithResubscribe,
  uniqueChannelName,
} from './realtimeChannel';
import { logger } from './logger';

const seenKey = (userId: string) => `announcement_last_seen:${userId}`;

export interface AnnouncementBadgeRow {
  sender_id?: unknown;
  receiver_type?: unknown;
  title?: unknown;
  message?: unknown;
  created_at?: unknown;
}

/**
 * Last-seen ke baad ki, mere audience ki, dusre ki bheji hui
 * announcement kitni hain. Session-complete wala message
 * announcement nahi hai, woh bhi nahi gina jaata.
 */
export function countUnseenAnnouncements(
  rows: readonly AnnouncementBadgeRow[],
  lastSeen: string,
  userId: string,
  profileType: string | null | undefined,
): number {
  const audiences = audiencesForProfile(profileType) as readonly string[];
  const seenAt = new Date(lastSeen).getTime();
  if (!Number.isFinite(seenAt)) return 0;
  return rows.filter((row) => {
    if (row.sender_id === userId) return false;
    if (typeof row.receiver_type !== 'string' ||
        !audiences.includes(row.receiver_type)) return false;
    const createdAt = new Date(String(row.created_at ?? '')).getTime();
    if (!Number.isFinite(createdAt) || createdAt <= seenAt) return false;
    return !isConsultationCompletedMessage({
      title: typeof row.title === 'string' ? row.title : '',
      message: typeof row.message === 'string' ? row.message : '',
    });
  }).length;
}

let watcherUserId: string | null = null;
let stopWatcherRealtime: (() => void) | null = null;
let appStateSub: { remove: () => void } | null = null;
let recountTimer: ReturnType<typeof setInterval> | null = null;
// Seen mark / nayi recount ke baad purani recount ka der se
// aaya jawab badge wapas nahi badhayega.
let generation = 0;

async function recount(userId: string): Promise<void> {
  const mine = ++generation;
  const stale = () => mine !== generation || watcherUserId !== userId;
  try {
    const lastSeen = await AsyncStorage.getItem(seenKey(userId));
    if (stale()) return;
    if (!lastSeen) {
      // Pehli baar purani announcement badge me nahi ginni.
      await AsyncStorage.setItem(seenKey(userId), new Date().toISOString());
      if (!stale()) setAppBadgePart('announcements', 0, userId);
      return;
    }
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('type')
      .eq('id', userId)
      .maybeSingle();
    if (stale()) return;
    if (profileError || !profile) {
      logger.warn('Announcement badge could not load profile');
      return;
    }
    const { data, error } = await supabase
      .from('notifications')
      .select('sender_id, receiver_type, title, message, created_at')
      .in('receiver_type', audiencesForProfile(profile.type as string))
      .gt('created_at', lastSeen)
      .neq('sender_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (stale()) return;
    if (error) {
      logger.warn('Announcement badge count could not be loaded');
      return;
    }
    setAppBadgePart(
      'announcements',
      countUnseenAnnouncements(
        (data ?? []) as AnnouncementBadgeRow[],
        lastSeen,
        userId,
        profile.type as string,
      ),
      userId,
    );
  } catch {
    // Net band ho to purana number hi rehne do.
    logger.warn('Announcement badge count could not be loaded');
  }
}

/**
 * Home se chalao (har role). Ek hi watcher rehta hai; account
 * badle to purana band hokar naya chalta hai.
 */
export function startAnnouncementBadgeWatcher(userId: string): void {
  if (!userId || watcherUserId === userId) return;
  stopAnnouncementBadgeWatcher();
  watcherUserId = userId;
  void recount(userId);

  stopWatcherRealtime = subscribeWithResubscribe(
    () => supabase
      .channel(uniqueChannelName(`announcement_badge_${userId}`))
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications' },
        () => { void recount(userId); },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'notifications' },
        () => { void recount(userId); },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'notifications' },
        () => { void recount(userId); },
      ),
    (channel) => supabase.removeChannel(channel),
    (status) => {
      if (shouldCatchUp(status) || shouldRetry(status)) {
        void recount(userId);
      }
    },
  );

  appStateSub = AppState.addEventListener('change', (state) => {
    if (state === 'active') void recount(userId);
  });
  recountTimer = setInterval(() => { void recount(userId); }, 60_000);
}

export function stopAnnouncementBadgeWatcher(): void {
  stopWatcherRealtime?.();
  stopWatcherRealtime = null;
  appStateSub?.remove();
  appStateSub = null;
  if (recountTimer) clearInterval(recountTimer);
  recountTimer = null;
  watcherUserId = null;
  generation += 1;
}

/**
 * Home par announcement dikh gayi: seen mark karo, icon badge
 * se announcement wala hissa saaf. Watcher wala user hi maana
 * jaata hai; chaaho to userId saaf de sakte ho.
 */
export async function markAnnouncementsSeen(
  userId?: string | null,
): Promise<void> {
  const owner = userId ?? watcherUserId;
  if (!owner) return;
  generation += 1;
  setAppBadgePart('announcements', 0, owner);
  try {
    await AsyncStorage.setItem(seenKey(owner), new Date().toISOString());
  } catch {
    // Badge hi hai, fail ho to app nahi rukna chahiye.
  }
}
