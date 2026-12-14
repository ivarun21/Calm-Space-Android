import { supabase } from '@/lib/supabase';

/**
 * Resolve a registration number to its login email WITHOUT anonymous
 * direct reads on the profiles table (an enumeration hole).
 *
 * Primary path is the get_login_email RPC (security definer, returns a
 * single email for an exact registration number). The direct-select
 * fallback only exists so older deployed databases without the RPC keep
 * working; once the RLS migration is applied it simply fails closed.
 */
export async function resolveLoginEmail(
  registrationNumber: string,
): Promise<{ email: string | null; lookupFailed: boolean }> {
  const reg = registrationNumber.trim();
  if (!/^\d+$/.test(reg)) return { email: null, lookupFailed: false };

  const { data, error } = await supabase.rpc('get_login_email', {
    reg_to_check: Number(reg),
  });
  if (!error) {
    return {
      email: typeof data === 'string' && data ? data : null,
      lookupFailed: false,
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('email')
    .eq('registration_number', reg)
    .maybeSingle();
  if (profileError) return { email: null, lookupFailed: true };
  return { email: profile?.email ?? null, lookupFailed: false };
}
