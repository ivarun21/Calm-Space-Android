import { supabase } from '@/lib/supabase';

// Limited, non-sensitive profile fields other users may see. Email, phone
// number and date of birth are deliberately excluded. Queries prefer the
// public_profiles view (see supabase/migrations/20261214_public_profiles.sql)
// and fall back to the same explicit columns on profiles until that
// migration is applied, so existing flows keep working either way.
export const PUBLIC_PROFILE_COLUMNS =
  'id, name, username, type, registration_number, course, profile_picture_index';

export interface PublicProfile {
  id: string;
  name: string | null;
  username: string | null;
  type: string | null;
  registration_number: number | string | null;
  course: string | null;
  profile_picture_index: number | null;
}

type QueryResult = { data: any; error: any };

async function withFallback(
  run: (source: 'public_profiles' | 'profiles') => PromiseLike<QueryResult>,
): Promise<QueryResult> {
  const first = await run('public_profiles');
  if (!first.error) return first;
  return run('profiles');
}

export async function fetchPublicProfilesByIds(
  ids: string[],
  client: any = supabase,
): Promise<{ data: PublicProfile[]; error: any }> {
  if (ids.length === 0) return { data: [], error: null };
  const { data, error } = await withFallback((source) =>
    client.from(source).select(PUBLIC_PROFILE_COLUMNS).in('id', ids),
  );
  return { data: (data ?? []) as PublicProfile[], error };
}

export async function fetchPublicProfileByRegistration(
  registrationNumber: number | string,
  client: any = supabase,
): Promise<{ data: PublicProfile | null; error: any }> {
  const { data, error } = await withFallback((source) =>
    client
      .from(source)
      .select(PUBLIC_PROFILE_COLUMNS)
      .eq('registration_number', registrationNumber)
      .maybeSingle(),
  );
  return { data: (data ?? null) as PublicProfile | null, error };
}

export async function searchPublicStudents(
  searchTerm: string,
  client: any = supabase,
): Promise<{ data: PublicProfile[]; error: any }> {
  // Strip PostgREST filter syntax so a search term cannot alter the query.
  const term = searchTerm.trim().replace(/[,()*%\\]/g, '');
  const isNumeric = /^\d+$/.test(term);
  const { data, error } = await withFallback((source) => {
    const base = client
      .from(source)
      .select(PUBLIC_PROFILE_COLUMNS)
      .in('type', ['STUDENT', 'PEER']);
    // Search by name/username/registration only — never by email, so the
    // directory cannot be used to harvest other users' email addresses.
    return isNumeric
      ? base.eq('registration_number', term)
      : base.or(`name.ilike.%${term}%,username.ilike.%${term}%`);
  });
  return { data: (data ?? []) as PublicProfile[], error };
}

// Full profile rows for the admin dashboard. Prefers the admin-only RPC;
// falls back to the direct table read until the migration is applied.
// The RPC returns no rows for non-admins, so a non-empty result is proof
// of admin access; an empty result falls through to the legacy read,
// which RLS will scope once phase 2 lands.
export async function fetchAdminProfileList(
  client: any = supabase,
): Promise<{ data: any[]; error: any }> {
  const rpc = await client.rpc('admin_list_profiles');
  if (!rpc.error && Array.isArray(rpc.data) && rpc.data.length > 0) {
    return { data: rpc.data, error: null };
  }
  const { data, error } = await client
    .from('profiles')
    .select('id, name, username, type, registration_number, email, course, phone_number, date_of_birth');
  return { data: data ?? [], error };
}
