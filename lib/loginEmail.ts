import { supabase } from '@/lib/supabase';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';

// Registration number -> login email via get_login_email RPC only.
// Login se pehle session nahi hota aur anon ko profiles padhne ki
// permission nahi hai: direct select fallback database log me
// "permission denied for table profiles" deta tha. RPC fail ho to
// lookupFailed batao, "wrong credentials" nahi.
export async function resolveLoginEmail(
  registrationNumber: string,
): Promise<{ email: string | null; lookupFailed: boolean }> {
  const reg = registrationNumber.trim();
  if (!/^\d+$/.test(reg)) return { email: null, lookupFailed: false };

  const { data, error } = await withNetworkTimeout(
    supabase.rpc('get_login_email', { reg_to_check: Number(reg) }),
    AUTH_TIMEOUTS.lookupMs,
    'Registration number lookup',
  );
  if (!error) {
    return {
      email: typeof data === 'string' && data ? data : null,
      lookupFailed: false,
    };
  }

  return { email: null, lookupFailed: true };
}
