// Announcement audience helpers.
import type { Notification } from '@/types/Notification';

export type AnnouncementAudience = Notification['receiver_type'];

/** Receiver types a profile of `profileType` may read (RLS mirrors this). */
export function audiencesForProfile(profileType: string | null | undefined): AnnouncementAudience[] {
  switch ((profileType ?? '').toUpperCase()) {
    case 'STUDENT': return ['ALL', 'STUDENTS'];
    case 'PEER': return ['ALL', 'STUDENTS', 'PEERS']; // peers are students too
    case 'EXPERT': return ['ALL', 'EXPERTS'];
    case 'ADMIN': return ['ALL', 'STUDENTS', 'PEERS', 'EXPERTS']; // no ADMIN audience in DB enum; admins read all
    default: return ['ALL'];
  }
}

export function isAnnouncementForProfile(
  row: Pick<Notification, 'receiver_type'>,
  profileType: string | null | undefined,
): boolean {
  return audiencesForProfile(profileType).includes(row.receiver_type);
}

/** Newest first, audience-filtered, capped for the home card. */
export function visibleAnnouncements(
  rows: readonly Notification[],
  profileType: string | null | undefined,
  limit = 20,
): Notification[] {
  return rows
    .filter((row) => isAnnouncementForProfile(row, profileType))
    .slice()
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, Math.max(0, limit));
}
