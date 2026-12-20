// Admin user management (20 Dec 2026): delete a user from the
// database, send a password-reset link, and the safety guards around
// both. Privacy: this module never reads private content (messages,
// journal, mood, gratitude, booking reason) — only profile metadata
// the admin already manages, plus counts.
//
// Delete goes through the security-definer RPC admin_delete_user
// (supabase/migrations/20261220_admin_data_management.sql), which
// re-checks every guard on the server. Until that migration is
// applied live (Varun's yes), the RPC is missing and this returns an
// honest "not switched on yet" error — it never falls back to a
// direct profile delete, which could leave a half-deleted account.

import { supabase } from './supabase';
import { isMissingRpcError } from './adminUpdates';

export interface ManageableUser {
  id: string;
  name?: string | null;
  email?: string | null;
  reg_no?: number | string | null;
  type?: string | null;
}

/** The one real admin account: never deletable, never demotable. */
export const ADMIN_ACCOUNT_EMAIL = 'calmspaces.admin@sgtuniversity.org';

/**
 * Play reviewer account (Test One). Deleting it would break Play
 * review sign-in, so the UI must warn extra before any delete.
 */
export const REVIEWER_EMAIL = 'helpdesk.calmspaces+test1@sgtuniversity.org';
export const REVIEWER_REGISTRATION = 900000101;

const emailOf = (user: ManageableUser | null | undefined): string =>
  typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';

export function isReviewerAccount(
  user: ManageableUser | null | undefined,
): boolean {
  if (!user) return false;
  if (emailOf(user) === REVIEWER_EMAIL) return true;
  return Number(user.reg_no) === REVIEWER_REGISTRATION;
}

export function isAdminAccount(
  user: ManageableUser | null | undefined,
): boolean {
  if (!user) return false;
  return (user.type ?? '').toUpperCase() === 'ADMIN' ||
    emailOf(user) === ADMIN_ACCOUNT_EMAIL;
}

/**
 * Who may be deleted from the admin panel: never yourself, never an
 * ADMIN account (the one-admin lock must not break). The reviewer
 * account is allowed only behind the extra warning in the UI; the
 * server RPC refuses self/ADMIN again regardless.
 */
export function canDeleteUser(
  adminId: string | null | undefined,
  target: ManageableUser | null | undefined,
): boolean {
  if (!adminId || !target?.id) return false;
  if (target.id === adminId) return false;
  if (isAdminAccount(target)) return false;
  return true;
}

export type DeleteUserResult =
  | { ok: true }
  | { ok: false; error: string; notSwitchedOn?: boolean };

const DELETE_FAILED = 'User could not be deleted right now. Please try again.';
export const DELETE_NOT_SWITCHED_ON =
  'User delete is not switched on in the database yet. Nothing was deleted.';

export async function deleteUserAsAdmin(
  adminId: string | null | undefined,
  target: ManageableUser | null | undefined,
  client: any = supabase,
): Promise<DeleteUserResult> {
  if (!canDeleteUser(adminId, target) || !target) {
    return { ok: false, error: 'This user cannot be deleted from here.' };
  }
  try {
    const { data, error } = await client.rpc('admin_delete_user', {
      target_user_id: target.id,
    });
    if (error) {
      if (isMissingRpcError(error)) {
        return { ok: false, error: DELETE_NOT_SWITCHED_ON, notSwitchedOn: true };
      }
      return { ok: false, error: DELETE_FAILED };
    }
    if (data === false) return { ok: false, error: DELETE_FAILED };
    return { ok: true };
  } catch {
    return { ok: false, error: DELETE_FAILED };
  }
}

/** A real email is needed before a reset link can be sent. */
export function canSendPasswordReset(
  adminId: string | null | undefined,
  target: ManageableUser | null | undefined,
): boolean {
  if (!adminId || !target?.id) return false;
  const email = emailOf(target);
  return email.includes('@') && email !== 'n/a';
}

export type PasswordResetResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Send the user a password-reset link on their own email. Uses the
 * public Supabase Auth endpoint, so it works with existing
 * permissions — no migration needed. The admin never sees or sets
 * the user's password.
 */
export async function sendPasswordResetLink(
  adminId: string | null | undefined,
  target: ManageableUser | null | undefined,
  client: any = supabase,
): Promise<PasswordResetResult> {
  if (!canSendPasswordReset(adminId, target) || !target) {
    return { ok: false, error: 'No email is saved for this user, so a reset link cannot be sent.' };
  }
  try {
    const { error } = await client.auth.resetPasswordForEmail(emailOf(target));
    if (error) {
      return { ok: false, error: 'Reset link could not be sent right now. Please try again.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Reset link could not be sent right now. Please try again.' };
  }
}

export interface UserMetadataCounts {
  activityCount: number | null;
  communityPostCount: number | null;
}

/**
 * Counts only, never content: how much activity is logged for the
 * user and how many public community posts they have. Private data
 * (messages, journal, mood, gratitude) is not counted or read here.
 * A count the database refuses comes back null ("—" in the UI).
 */
export async function fetchUserMetadataCounts(
  targetId: string,
  client: any = supabase,
): Promise<UserMetadataCounts> {
  const headCount = async (
    table: string,
    column: string,
  ): Promise<number | null> => {
    try {
      const { count, error } = await client
        .from(table)
        .select('id', { count: 'exact', head: true })
        .eq(column, targetId);
      if (error) return null;
      return count ?? 0;
    } catch {
      return null;
    }
  };
  const [activityCount, communityPostCount] = await Promise.all([
    headCount('audit_log', 'actor_id'),
    headCount('community_post', 'profile_id'),
  ]);
  return { activityCount, communityPostCount };
}
