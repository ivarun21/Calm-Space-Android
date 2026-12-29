// App icon par red dot / number sirf teen cheezon par aayega
// (Varun, 29 Dec 2026): announcement, dusre user ka message,
// aur nayi community post. Baaki har notification (mood,
// motivational, session/booking, help, SOS, report,
// report_update, naya user, general) icon par number nahi
// badhayegi — band app mein bhi nahi. Isiliye ye list ek hi
// jagah hai: handler, channels aur badge total sab yahi se
// padhte hain, taaki koi raasta chhoot na jaaye.

export const BADGE_NOTIFICATION_TYPES = [
  'message',
  'announcement',
  'community_post',
] as const;

export type BadgeNotificationType = (typeof BADGE_NOTIFICATION_TYPES)[number];

/** Kya is notification type par app icon badge aana chahiye? */
export function isBadgeNotificationType(type: unknown): type is BadgeNotificationType {
  return typeof type === 'string' &&
    (BADGE_NOTIFICATION_TYPES as readonly string[]).includes(type);
}

/**
 * Android channels aur unka badge niyam.
 *
 * Dhyaan: phone par ek baar bana channel ka showBadge baad mein
 * code se nahi badalta (Android ka niyam hai; sirf user Settings
 * se badal sakta hai). Purane channels bina showBadge ke bane
 * the, matlab default true — isliye bina-badge wale channels
 * naye `_v2` id par le jaaye gaye hain, warna purane phone par
 * mood/session/help par bhi dot aata rehta. Badge wale teen
 * channel purane id par hi hain (unka default true pehle se
 * sahi tha), fresh install par showBadge true saaf likha hai.
 */
export const NOTIFICATION_CHANNELS = [
  { id: 'messages', name: 'Messages', showBadge: true },
  { id: 'announcements', name: 'Announcements', showBadge: true },
  { id: 'community', name: 'Community', showBadge: true },
  { id: 'general_v2', name: 'General', showBadge: false },
  { id: 'bookings_v2', name: 'Sessions', showBadge: false },
  { id: 'reminders_v2', name: 'Reminders', showBadge: false },
  { id: 'admin_v2', name: 'Admin alerts', showBadge: false },
  { id: 'sos_v2', name: 'SOS alerts', showBadge: false },
  { id: 'motivational_v2', name: 'Motivational quotes', showBadge: false },
] as const;

export type NotificationChannelId = (typeof NOTIFICATION_CHANNELS)[number]['id'];

/** Purane bina-badge channel id, jo ab istemal nahi hote. */
export const LEGACY_NON_BADGE_CHANNEL_IDS = [
  'default',
  'bookings',
  'reminders',
  'admin',
  'sos',
  'motivational',
] as const;

/** Channel id se badge niyam; anjaan channel par badge nahi. */
export function channelShowsBadge(channelId: unknown): boolean {
  return NOTIFICATION_CHANNELS.some(
    (channel) => channel.id === channelId && channel.showBadge,
  );
}
