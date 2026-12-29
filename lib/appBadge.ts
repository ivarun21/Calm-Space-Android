/**
 * App icon badge ka kul number ek hi jagah se banta hai:
 *   bina padhe message + nayi community post + nayi announcement.
 * Teeno hisse apni-apni jagah gine jaate hain (unreadMessages,
 * useCommunityBadge, announcementBadge) aur yahan report hote
 * hain; kul number phone par syncAppBadgeCount se lagta hai.
 * Iske alawa koi notification icon number nahi badha sakti.
 */
import { syncAppBadgeCount } from './notificationService';

export type AppBadgePart = 'messages' | 'community' | 'announcements';

export interface AppBadgeParts {
  messages: number;
  community: number;
  announcements: number;
}

const cleanCount = (value: number): number =>
  Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

/** Teeno hisso ka kul; galat/negative ginti 0 maani jaati hai. */
export function appBadgeTotal(parts: AppBadgeParts): number {
  return cleanCount(parts.messages) +
    cleanCount(parts.community) +
    cleanCount(parts.announcements);
}

const parts: AppBadgeParts = { messages: 0, community: 0, announcements: 0 };
let badgeOwner: string | null = null;
let lastSyncedTotal: number | null = null;

function sync(): void {
  const total = appBadgeTotal(parts);
  if (total === lastSyncedTotal) return;
  lastSyncedTotal = total;
  void syncAppBadgeCount(total);
}

/** Abhi ka kul badge number (local message notification ke liye). */
export function getAppBadgeTotal(): number {
  return appBadgeTotal(parts);
}

export function getAppBadgeParts(): AppBadgeParts {
  return { ...parts };
}

/**
 * Ek hisse ki taaza ginti report karo. Account badal gaya ho to
 * purane account ke hisse saaf ho jaate hain, taaki dusre user
 * ka number naye account ke icon par na dikhe.
 */
export function setAppBadgePart(
  part: AppBadgePart,
  count: number,
  ownerId?: string | null,
): void {
  if (ownerId) {
    if (badgeOwner && badgeOwner !== ownerId) {
      parts.messages = 0;
      parts.community = 0;
      parts.announcements = 0;
      lastSyncedTotal = null;
    }
    badgeOwner = ownerId;
  }
  parts[part] = cleanCount(count);
  sync();
}

/** Logout / account band: saare hisse 0, icon number saaf. */
export function clearAppBadge(): void {
  parts.messages = 0;
  parts.community = 0;
  parts.announcements = 0;
  badgeOwner = null;
  sync();
}
