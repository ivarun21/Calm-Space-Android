import { supabase } from '@/lib/supabase';

// Registration number -> login email via get_login_email RPC (no anonymous
// profile reads). Direct-select fallback fails closed after RLS migration.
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
