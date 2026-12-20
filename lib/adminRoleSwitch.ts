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

// Role switch ke baad navigation guard ko turant naya type pata
// chale. Pehle guard ke paas purana type cache mein rehta tha:
// Expert/Student panel khulte hi guard use galat area samajh kar
// login par bhejta, login wapas panel par, aur screen loading
// circle ke saath aage-peeche slide hoti rehti thi (tab bar bhi
// dohra dikhta tha). App band karke kholne par hi theek hota tha.
type ProfileTypeListener = (type: SwitchableRole) => void;
const profileTypeListeners = new Set<ProfileTypeListener>();

export function subscribeProfileTypeChange(
  listener: ProfileTypeListener,
): () => void {
  profileTypeListeners.add(listener);
  return () => { profileTypeListeners.delete(listener); };
}

export function notifyProfileTypeChange(type: SwitchableRole): void {
  profileTypeListeners.forEach((listener) => listener(type));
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
    // Guard ka cache navigation se pehle hi naya type le le, taaki
    // naya panel bina bounce/loading loop ke seedha khule.
    notifyProfileTypeChange(role);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Role could not be changed right now. Please try again.' };
  }
}

export function panelRouteForRole(role: SwitchableRole): string {
  // Asli home screen wale route hi chalenge: /admin, /expert aur
  // /student naam ki koi screen hai hi nahi, wahan jaane par
  // Page Not Found aata tha. Login bhi yahi route use karta hai.
  if (role === 'ADMIN') return '/admin/admin-home';
  if (role === 'EXPERT') return '/expert/expert-home';
  return '/student/student-home';
}
