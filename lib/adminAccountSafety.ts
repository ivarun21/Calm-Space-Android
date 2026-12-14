import { supabase } from '@/lib/supabase';

export function isVerifiedAdminAccount(
  requestedId: string | null | undefined,
  authenticatedId: string | null | undefined,
  profile: { id?: unknown; type?: unknown } | null | undefined,
): boolean {
  return Boolean(requestedId && requestedId === authenticatedId &&
    profile?.id === requestedId && profile?.type === 'ADMIN');
}

export function isAllowedAdminRoleChange(
  requesterId: string | null | undefined,
  targetId: string | null | undefined,
  newType: string,
): boolean {
  return Boolean(requesterId && targetId && requesterId !== targetId &&
    ['STUDENT', 'PEER', 'EXPERT', 'ADMIN'].includes(newType));
}

export function isConfirmedAdminRoleUpdate(
  saved: { id?: unknown; type?: unknown } | null | undefined,
  targetId: string,
  newType: string,
): boolean {
  return Boolean(saved && targetId && saved.id === targetId && saved.type === newType);
}

/** Defense-in-depth: client checks never replace server-enforced ADMIN RLS/RPC rules. */
export async function verifyActiveAdminAccount(expectedId: string | null | undefined): Promise<boolean> {
  if (!expectedId) return false;
  try {
    const { data: identity, error: identityError } = await supabase.auth.getUser();
    if (identityError || identity.user?.id !== expectedId) return false;
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, type')
      .eq('id', expectedId)
      .maybeSingle();
    if (profileError || !isVerifiedAdminAccount(expectedId, identity.user.id, profile)) return false;
    const { data: freshIdentity, error: freshError } = await supabase.auth.getUser();
    return !freshError && isVerifiedAdminAccount(expectedId, freshIdentity.user?.id, profile);
  } catch {
    return false;
  }
}

export type AdminRequestStatus = 'approved' | 'pending' | 'rejected';

/**
 * Only a real status from the profile row may be shown. Profiles without
 * a request_status get null (no badge) instead of a fabricated APPROVED.
 */
export function normalizeAdminRequestStatus(value: unknown): AdminRequestStatus | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return normalized === 'approved' || normalized === 'pending' || normalized === 'rejected'
    ? normalized
    : null;
}
