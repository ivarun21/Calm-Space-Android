/**
 * Unread message badge + in-app incoming-message notification.
 *
 * One module-level watcher per signed-in user: it counts unread rows
 * (receiver = me, is_read = false), keeps the count live over realtime
 * while the app is running, and puts a local notification in the
 * phone's notification centre for each new message while the app is
 * open. Background/killed app is covered by the server push, so the
 * local one is skipped then to avoid two notifications per message.
 */
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { supabase } from './supabase';
import { shouldSuppressMessageNotification } from './notificationNavigation';
import { showIncomingMessageNotification } from './notificationService';
import { getAppBadgeTotal, setAppBadgePart } from './appBadge';
import { shouldCatchUp, shouldRetry, subscribeWithResubscribe, uniqueChannelName } from './realtimeChannel';
import { logger } from './logger';

export interface IncomingMessageRow {
  id?: unknown;
  sender_id?: unknown;
  receiver_id?: unknown;
  sender_name?: unknown;
  is_read?: unknown;
}

/** Badge text: hidden at zero, capped so the dot stays a dot. */
export function formatUnreadBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? '99+' : String(Math.floor(count));
}

/**
 * A realtime INSERT earns a phone notification only when it is a new
 * unread message to me from someone else, not already notified, and
 * not from the chat already on screen or a blocked sender.
 */
export function shouldNotifyIncomingMessage(
  row: IncomingMessageRow | null | undefined,
  userId: string,
  notifiedIds: ReadonlySet<string>,
): boolean {
  if (!row || typeof row.id !== 'string' || !row.id) return false;
  if (row.receiver_id !== userId) return false;
  if (typeof row.sender_id !== 'string' || row.sender_id === userId) return false;
  if (row.is_read === true) return false;
  if (notifiedIds.has(row.id)) return false;
  return !shouldSuppressMessageNotification({
    type: 'message',
    senderId: row.sender_id,
  });
}

let unreadCount = 0;
const listeners = new Set<() => void>();

function setUnreadCount(next: number): void {
  const clean = Number.isFinite(next) && next > 0 ? Math.floor(next) : 0;
  const changed = clean !== unreadCount;
  unreadCount = clean;
  if (changed) listeners.forEach((listener) => listener());
  // Icon badge sirf message ka nahi hai: kul number
  // message + community + announcement se banta hai.
  // Ginti wahi ho tab bhi report karo: account badalne par
  // kul number reset hua ho sakta hai.
  setAppBadgePart('messages', clean, watcherUserId);
}

export function getUnreadMessageCount(): number {
  return unreadCount;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Live unread count for badges on the home Messages box / tabs. */
export function useUnreadMessageCount(): number {
  return useSyncExternalStore(subscribe, getUnreadMessageCount, getUnreadMessageCount);
}

let watcherUserId: string | null = null;
let stopWatcherRealtime: (() => void) | null = null;
let appStateSub: { remove: () => void } | null = null;
const notifiedIds = new Set<string>();

async function refreshUnreadCount(userId: string): Promise<void> {
  try {
  const { count, error } = await supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('receiver_id', userId)
    .eq('is_read', false);
  if (watcherUserId !== userId) return;
  if (error || count == null) {
    logger.warn('Unread message count could not be loaded');
    return;
  }
  setUnreadCount(count);
  } catch {
    // A network throw here must not become an unhandled rejection;
    // the next realtime event / foreground refresh retries.
    logger.warn('Unread message count could not be loaded');
  }
}

async function notifyIncoming(row: IncomingMessageRow, userId: string): Promise<void> {
  // Background/killed: the server push already notifies. Showing the
  // local one too would put two notifications in the tray.
  if (AppState.currentState !== 'active') return;
  if (!shouldNotifyIncomingMessage(row, userId, notifiedIds)) return;
  notifiedIds.add(row.id as string);
  if (notifiedIds.size > 200) notifiedIds.clear();
  if (watcherUserId !== userId) return;
  const senderName = typeof row.sender_name === 'string' && row.sender_name.trim()
    ? row.sender_name.trim()
    : 'Calm Space';
  try {
    await showIncomingMessageNotification({
      senderId: row.sender_id as string,
      senderName,
      // Icon par kul number: message + community + announcement.
      badge: getAppBadgeTotal(),
    });
  } catch {
    // Notification display is best-effort; never an unhandled rejection.
    logger.warn('Incoming message notification could not be shown');
  }
}

/**
 * Start (or keep) the watcher for this user. Safe to call from every
 * home screen; it stays alive for the session so a message notifies
 * even while the user is on another screen.
 */
export function startUnreadMessageWatcher(userId: string): void {
  if (!userId || watcherUserId === userId) return;
  stopUnreadMessageWatcher();
  watcherUserId = userId;
  void refreshUnreadCount(userId);

  stopWatcherRealtime = subscribeWithResubscribe(
    () => supabase
    .channel(uniqueChannelName(`unread_messages_${userId}`))
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'messages',
      filter: `receiver_id=eq.${userId}`,
    }, (payload) => {
      const row = payload.new as IncomingMessageRow;
      // Count first so the notification badge carries the new total;
      // the exact refresh right after corrects any drift.
      if (row?.is_read !== true && row?.sender_id !== userId) {
        setUnreadCount(unreadCount + 1);
      }
      void notifyIncoming(row, userId);
      void refreshUnreadCount(userId);
    })
    .on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'messages',
      filter: `receiver_id=eq.${userId}`,
    }, () => {
      // Opening a chat marks its messages read; the badge drops here.
      void refreshUnreadCount(userId);
    })
    .on('postgres_changes', {
      // DELETE par filter mat lagao: purani row me receiver_id
      // pakka nahi milta aur database "invalid column for
      // filter" deta hai. Count refresh waise bhi apna hi hai.
      event: 'DELETE', schema: 'public', table: 'messages',
    }, () => {
      void refreshUnreadCount(userId);
    }),
    (channel) => supabase.removeChannel(channel),
    (status) => {
      if (shouldCatchUp(status) || shouldRetry(status)) {
        void refreshUnreadCount(userId);
      }
    },
  );

  appStateSub = AppState.addEventListener('change', (state) => {
    if (state === 'active') void refreshUnreadCount(userId);
  });
}

/** Stop on sign-out / account switch; message wala badge hissa saaf. */
export function stopUnreadMessageWatcher(): void {
  stopWatcherRealtime?.();
  stopWatcherRealtime = null;
  appStateSub?.remove();
  appStateSub = null;
  watcherUserId = null;
  notifiedIds.clear();
  setUnreadCount(0);
}

