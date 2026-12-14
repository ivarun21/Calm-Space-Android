/**
 * Report / block safety for user-generated content (Varun Kumar).
 *
 * Play UGC policy requires in-app reporting and blocking. The server
 * tables (user_blocks, content_reports) arrive with
 * supabase/migrations/20261214_user_safety.sql, which Varun applies
 * after review. Until then this module fails safe:
 *  - blocks are stored per-account on the device first, so hiding a
 *    blocked author's posts/comments/conversations works immediately,
 *    and are also written to the server when the table exists;
 *  - reports go to content_reports, falling back to the existing
 *    admin-read `help` table (IDs only, never private message text).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';

export type ReportTargetType = 'post' | 'comment' | 'message' | 'user';

export const REPORT_REASONS = [
  'Harassment or bullying',
  'Hate speech',
  'Sexual or inappropriate content',
  'Spam or scam',
  'Self-harm concern',
  'Other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUserId(id: unknown): id is string {
  return typeof id === 'string' && UUID_RE.test(id);
}

export interface ReportInput {
  reporterId: string;
  targetType: ReportTargetType;
  /** Post/comment/message id, or the reported user's id for 'user'. */
  targetId: string;
  /** Author of the reported content, when known. */
  reportedUserId?: string | null;
  reason: ReportReason;
}

export function validateReportInput(input: ReportInput): string | null {
  if (!isValidUserId(input.reporterId)) return 'Sign in again before reporting.';
  if (!input.targetId || typeof input.targetId !== 'string' || input.targetId.length > 100) {
    return 'This content cannot be reported.';
  }
  if (!REPORT_REASONS.includes(input.reason)) return 'Choose a report reason.';
  if (input.reportedUserId && input.reportedUserId === input.reporterId) {
    return 'You cannot report your own content.';
  }
  return null;
}

/** Hide content whose author is blocked. Own content is never hidden. */
export function filterBlockedContent<T extends { author_id?: string | null }>(
  items: T[],
  blockedIds: ReadonlySet<string>,
  viewerId: string | null,
): T[] {
  if (blockedIds.size === 0) return items;
  return items.filter(
    (item) => !item.author_id || item.author_id === viewerId || !blockedIds.has(item.author_id),
  );
}

export function blockedStorageKey(viewerId: string): string {
  return `blocked_users:${viewerId}`;
}

export function parseBlockedIds(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter(isValidUserId));
  } catch {
    return new Set();
  }
}

/** Local (device) block list — works before the server migration. */
export async function loadLocalBlockedIds(viewerId: string): Promise<Set<string>> {
  try {
    return parseBlockedIds(await AsyncStorage.getItem(blockedStorageKey(viewerId)));
  } catch {
    return new Set();
  }
}

async function saveLocalBlockedIds(viewerId: string, ids: ReadonlySet<string>): Promise<void> {
  try {
    await AsyncStorage.setItem(blockedStorageKey(viewerId), JSON.stringify([...ids]));
  } catch {
    // Best effort; the server copy is authoritative once migrated.
  }
}

/**
 * Union of device + server blocks. A missing user_blocks table
 * (pre-migration) is not an error — the device list still applies.
 */
export async function loadBlockedIds(viewerId: string): Promise<Set<string>> {
  const ids = await loadLocalBlockedIds(viewerId);
  try {
    const { data, error } = await supabase
      .from('user_blocks')
      .select('blocked_id')
      .eq('blocker_id', viewerId);
    if (!error && data) {
      for (const row of data as { blocked_id: string }[]) {
        if (isValidUserId(row.blocked_id)) ids.add(row.blocked_id);
      }
    }
  } catch {
    // Offline / pre-migration: device list only.
  }
  return ids;
}

export async function blockUser(viewerId: string, blockedId: string): Promise<boolean> {
  if (!isValidUserId(viewerId) || !isValidUserId(blockedId) || viewerId === blockedId) {
    return false;
  }
  const ids = await loadLocalBlockedIds(viewerId);
  ids.add(blockedId);
  await saveLocalBlockedIds(viewerId, ids);
  try {
    // Duplicate (already blocked) is fine; missing table is fine too —
    // the device list above already hides this author.
    await supabase
      .from('user_blocks')
      .insert([{ blocker_id: viewerId, blocked_id: blockedId }]);
  } catch {
    logger.debug('Block saved on device only (server unavailable)');
  }
  return true;
}

export async function unblockUser(viewerId: string, blockedId: string): Promise<boolean> {
  if (!isValidUserId(viewerId) || !isValidUserId(blockedId)) return false;
  const ids = await loadLocalBlockedIds(viewerId);
  ids.delete(blockedId);
  await saveLocalBlockedIds(viewerId, ids);
  try {
    await supabase
      .from('user_blocks')
      .delete()
      .eq('blocker_id', viewerId)
      .eq('blocked_id', blockedId);
  } catch {
    logger.debug('Unblock saved on device only (server unavailable)');
  }
  return true;
}

/**
 * Submit a report. Returns true only when a server row was accepted
 * (content_reports, or the admin-read help table as pre-migration
 * fallback). Never includes the reported content's text.
 */
export async function submitReport(input: ReportInput): Promise<boolean> {
  if (validateReportInput(input)) return false;
  try {
    const { error } = await supabase.from('content_reports').insert([
      {
        reporter_id: input.reporterId,
        reported_user_id: isValidUserId(input.reportedUserId) ? input.reportedUserId : null,
        target_type: input.targetType,
        target_id: input.targetId,
        reason: input.reason,
      },
    ]);
    if (!error) return true;
  } catch {
    // Fall through to the help-table fallback.
  }
  try {
    const { error } = await supabase.from('help').insert([
      {
        message:
          `[Content report] type=${input.targetType} target=${input.targetId} ` +
          `reported_user=${input.reportedUserId ?? 'unknown'} ` +
          `reporter=${input.reporterId} reason=${input.reason}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);
    return !error;
  } catch {
    return false;
  }
}
