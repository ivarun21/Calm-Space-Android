// Admin data cleanup (20 Dec 2026): old, unused rows the admin can
// delete from the panel so the database stays light however much
// data grows. Every category shows its count first and every delete
// asks for confirmation in the UI.
//
// Privacy line: private user content is NEVER a cleanup category —
// no messages, journal, mood, gratitude or booking reasons. Only
// operational rows: old announcements, old SOS locations, old help
// messages, resolved reports, past schedule slots, old activity.
//
// Delete path: the security-definer RPC admin_cleanup_data
// (supabase/migrations/20261220_admin_data_management.sql) enforces
// admin rights and a minimum age per category on the server. Until
// that migration is applied live (Varun's yes), categories whose
// direct admin delete already works today (help messages,
// announcements — the same direct deletes the panel already uses)
// fall back to a verified direct delete; the rest honestly report
// "not switched on in the database yet" and delete nothing.

import { supabase } from './supabase';
import { isMissingRpcError } from './adminUpdates';

export type CleanupCategoryKey =
  | 'announcements'
  | 'sos_locations'
  | 'help_messages'
  | 'resolved_reports'
  | 'past_schedules'
  | 'activity_logs';

export interface CleanupCategory {
  key: CleanupCategoryKey;
  title: string;
  description: string;
  /** Rows older than this many days are counted and deletable. */
  olderThanDays: number;
  /** Table + time column used for the count (and direct fallback). */
  table: string;
  timeColumn: string;
  /** Extra filter for count/direct delete (e.g. resolved only). */
  applyFilter?: (query: any) => any;
  /**
   * True when a direct admin delete on this table already works with
   * today's permissions (proven by existing panel features), so it
   * is a safe fallback until the RPC migration is applied.
   */
  directDeleteAllowed: boolean;
}

export const CLEANUP_CATEGORIES: CleanupCategory[] = [
  {
    key: 'announcements',
    title: 'Old announcements',
    description: 'Announcements older than 90 days. Students no longer need them.',
    olderThanDays: 90,
    table: 'notifications',
    timeColumn: 'created_at',
    directDeleteAllowed: true,
  },
  {
    key: 'sos_locations',
    title: 'Old SOS locations',
    description: 'Shared SOS locations older than 30 days. Old location rows should not stay saved.',
    olderThanDays: 30,
    table: 'student_locations',
    timeColumn: 'shared_at',
    directDeleteAllowed: false,
  },
  {
    key: 'help_messages',
    title: 'Old help messages',
    description: 'Help messages older than 90 days.',
    olderThanDays: 90,
    table: 'help',
    timeColumn: 'created_at',
    directDeleteAllowed: true,
  },
  {
    key: 'resolved_reports',
    title: 'Resolved content reports',
    description: 'Reports already actioned or dismissed, older than 90 days. Pending reports are never touched.',
    olderThanDays: 90,
    table: 'content_reports',
    timeColumn: 'created_at',
    applyFilter: (q) => q.in('status', ['actioned', 'dismissed']),
    directDeleteAllowed: false,
  },
  {
    key: 'past_schedules',
    title: 'Past schedule slots',
    description: 'Expert and peer slots from more than 30 days ago. Bookings themselves are never deleted.',
    olderThanDays: 30,
    table: 'expert_schedule',
    timeColumn: 'date',
    directDeleteAllowed: false,
  },
  {
    key: 'activity_logs',
    title: 'Old activity logs',
    description: 'Activity older than one month. Newer activity can never be deleted (same rule as the Safety tab).',
    olderThanDays: 30,
    table: 'audit_log',
    timeColumn: 'created_at',
    directDeleteAllowed: false,
  },
];

export function cleanupCutoffIso(
  olderThanDays: number,
  now: Date = new Date(),
): string {
  return new Date(now.getTime() - olderThanDays * 24 * 60 * 60 * 1000)
    .toISOString();
}

/** Count of deletable rows; null when the database will not say. */
export async function fetchCleanupCount(
  category: CleanupCategory,
  client: any = supabase,
  now: Date = new Date(),
): Promise<number | null> {
  try {
    let query = client
      .from(category.table)
      .select('id', { count: 'exact', head: true })
      .lt(category.timeColumn, cleanupCutoffIso(category.olderThanDays, now));
    if (category.applyFilter) query = category.applyFilter(query);
    const { count, error } = await query;
    if (error) return null;
    // Past slots live in two tables; add the peer table's count.
    if (category.key === 'past_schedules') {
      const peer = await client
        .from('student_schedule')
        .select('id', { count: 'exact', head: true })
        .lt('date', cleanupCutoffIso(category.olderThanDays, now));
      if (peer.error) return count ?? 0;
      return (count ?? 0) + (peer.count ?? 0);
    }
    return count ?? 0;
  } catch {
    return null;
  }
}

export type CleanupResult =
  | { ok: true; deletedCount: number; via: 'rpc' | 'direct' }
  | { ok: false; error: string; notSwitchedOn?: boolean };

export const CLEANUP_NOT_SWITCHED_ON =
  'This cleanup is not switched on in the database yet. Nothing was deleted.';
const CLEANUP_FAILED = 'Cleanup could not be completed right now. Please try again.';

/**
 * Delete one category's old rows. Activity logs keep their existing
 * dedicated RPC (one-month rule inside it). Everything else uses
 * admin_cleanup_data, with the proven direct deletes as fallback.
 * A direct delete that removes 0 rows while the count said rows
 * exist is reported as not switched on — never as fake success.
 */
export async function runDataCleanup(
  category: CleanupCategory,
  expectedCount: number | null,
  client: any = supabase,
  now: Date = new Date(),
): Promise<CleanupResult> {
  try {
    if (category.key === 'activity_logs') {
      const { data, error } = await client.rpc(
        'admin_delete_old_activity_logs',
        { p_from: null, p_to: null, p_user_id: null },
      );
      if (error) {
        return isMissingRpcError(error)
          ? { ok: false, error: CLEANUP_NOT_SWITCHED_ON, notSwitchedOn: true }
          : { ok: false, error: CLEANUP_FAILED };
      }
      return { ok: true, deletedCount: Number(data ?? 0) || 0, via: 'rpc' };
    }

    const rpc = await client.rpc('admin_cleanup_data', {
      p_category: category.key,
      p_older_than_days: category.olderThanDays,
    });
    if (!rpc.error) {
      return { ok: true, deletedCount: Number(rpc.data ?? 0) || 0, via: 'rpc' };
    }
    if (!isMissingRpcError(rpc.error)) {
      return { ok: false, error: CLEANUP_FAILED };
    }
    if (!category.directDeleteAllowed) {
      return { ok: false, error: CLEANUP_NOT_SWITCHED_ON, notSwitchedOn: true };
    }

    let query = client
      .from(category.table)
      .delete()
      .lt(category.timeColumn, cleanupCutoffIso(category.olderThanDays, now));
    if (category.applyFilter) query = category.applyFilter(query);
    const { data, error } = await query.select('id');
    if (error) return { ok: false, error: CLEANUP_FAILED };
    const deletedCount = Array.isArray(data) ? data.length : 0;
    if (deletedCount === 0 && (expectedCount ?? 0) > 0) {
      // Rows exist but the delete removed none: permissions do not
      // allow it yet. Say so instead of claiming success.
      return { ok: false, error: CLEANUP_NOT_SWITCHED_ON, notSwitchedOn: true };
    }
    return { ok: true, deletedCount, via: 'direct' };
  } catch {
    return { ok: false, error: CLEANUP_FAILED };
  }
}
