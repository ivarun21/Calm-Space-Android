// Sirf Calm Space Admin account khud ka role badal sakta hai
// (panel check ke liye Peer/Expert, phir wapas Admin). Baaki
// user apna role kabhi nahi badal sakta; dusro ka role Admin
// badalta hai. Server RPC bhi yahi jaanchta hai, ye sirf UI hai.
import { supabase } from './supabase';
import { AUTH_TIMEOUTS, withNetworkTimeout } from './networkTimeout';

export { isAdminAccountEmail } from './adminAccount';

export type SwitchableRole = 'ADMIN' | 'EXPERT' | 'PEER' | 'STUDENT';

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

const SWITCH_FAILED = 'Role could not be changed right now. Please try again.';

/** Server ki rok saaf English mein, raw error kabhi nahi. */
export function switchRoleErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
): string {
  const message = (error?.message ?? '').toLowerCase();
  if (error?.code === 'PGRST202' || error?.code === '42883' ||
      message.includes('could not find the function') ||
      (message.includes('function') && message.includes('does not exist'))) {
    return 'Role switch is not switched on yet. Please try again later.';
  }
  if (message.includes('only the calm space admin account')) {
    return 'Only the Support Team account can switch its own role.';
  }
  if (message.includes('only the calm space admin account can be admin') ||
      message.includes('profiles_only_one_admin')) {
    return 'Another account has the Support Team role right now, so this role could not be changed.';
  }
  if (message.includes('cannot be changed') ||
      message.includes('profile_field') ||
      message.includes('you cannot change your own role')) {
    return 'This account role cannot be changed from here.';
  }
  if (message.includes('timed out') || message.includes('timeout')) {
    return 'The change took too long. Check your internet and try again.';
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'No internet connection. Check your internet and try again.';
  }
  return SWITCH_FAILED;
}

/** RPC jawab row, row-list ya type string — sab samjho. */
function savedTypeFromResult(data: unknown): string | null {
  if (typeof data === 'string') return data.toUpperCase();
  if (Array.isArray(data)) {
    return data.length ? savedTypeFromResult(data[0]) : null;
  }
  if (data && typeof data === 'object') {
    const type = (data as { type?: unknown }).type;
    return typeof type === 'string' ? type.toUpperCase() : null;
  }
  return null;
}

export async function switchAdminAccountRole(
  role: SwitchableRole,
  client: any = supabase,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data, error } = await withNetworkTimeout<{
      data: unknown;
      error: { code?: string; message?: string } | null;
    }>(
      client.rpc('set_admin_account_role', { new_type: role }),
      AUTH_TIMEOUTS.lookupMs,
      'Role switch',
    );
    if (error) return { ok: false, error: switchRoleErrorMessage(error) };
    let saved = savedTypeFromResult(data);
    if (saved !== role) {
      // Purana RPC khaali (void) jawab deta tha: role badal bhi
      // gaya ho to app "not changed" dikha deta tha. Apni profile
      // dobara padh kar pakka karo ki asal mein kya save hai.
      const userId = (await client.auth?.getUser?.())?.data?.user?.id;
      if (userId && client.from) {
        const { data: profile } = await withNetworkTimeout<{
          data: { type?: unknown } | null;
        }>(
          client.from('profiles').select('type').eq('id', userId).maybeSingle(),
          AUTH_TIMEOUTS.lookupMs,
          'Role switch',
        );
        saved = typeof profile?.type === 'string'
          ? profile.type.toUpperCase()
          : null;
      }
    }
    if (saved !== role) return { ok: false, error: SWITCH_FAILED };
    // Guard ka cache navigation se pehle hi naya type le le, taaki
    // naya panel bina bounce/loading loop ke seedha khule.
    notifyProfileTypeChange(role);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: switchRoleErrorMessage(
        error instanceof Error ? { message: error.message } : null,
      ),
    };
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
