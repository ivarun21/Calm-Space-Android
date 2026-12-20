// Sirf Calm Space Admin account khud ka role badal sakta hai
// (panel check ke liye Peer/Expert, phir wapas Admin). Baaki
// user apna role kabhi nahi badal sakta; dusro ka role Admin
// badalta hai. Server RPC bhi yahi jaanchta hai, ye sirf UI hai.
import { supabase } from './supabase';
import { ADMIN_ACCOUNT_EMAIL } from './adminUserManage';

export type SwitchableRole = 'ADMIN' | 'EXPERT' | 'PEER' | 'STUDENT';

export function isAdminAccountEmail(email: unknown): boolean {
  return typeof email === 'string'
    && email.trim().toLowerCase() === ADMIN_ACCOUNT_EMAIL;
}

export async function switchAdminAccountRole(
  role: SwitchableRole,
  client: any = supabase,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data, error } = await client.rpc('set_admin_account_role', {
      new_type: role,
    });
    if (error) return { ok: false, error: 'Role could not be changed right now. Please try again.' };
    const saved = typeof data?.type === 'string' ? data.type.toUpperCase() : null;
    if (saved !== role) {
      return { ok: false, error: 'Role could not be changed right now. Please try again.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Role could not be changed right now. Please try again.' };
  }
}

export function panelRouteForRole(role: SwitchableRole): string {
  if (role === 'ADMIN') return '/admin';
  if (role === 'EXPERT') return '/expert';
  return '/student';
}
