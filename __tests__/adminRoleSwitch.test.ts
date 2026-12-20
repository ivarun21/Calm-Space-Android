import { readFileSync } from 'fs';
import { join } from 'path';
import {
  isAdminAccountEmail, panelRouteForRole, subscribeProfileTypeChange,
  switchAdminAccountRole,
} from '@/lib/adminRoleSwitch';

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261220_admin_role_switch.sql'),
  'utf8',
);

describe('admin account role switch', () => {
  it('option sirf admin account email par', () => {
    expect(isAdminAccountEmail('calmspaces.admin@sgtuniversity.org')).toBe(true);
    expect(isAdminAccountEmail('student@sgtuniversity.org')).toBe(false);
    expect(isAdminAccountEmail(null)).toBe(false);
  });

  it('RPC se Peer aur wapas Admin', async () => {
    const calls: unknown[] = [];
    const client = {
      rpc: async (name: string, args: { new_type: string }) => {
        calls.push([name, args]);
        return { data: { type: args.new_type }, error: null };
      },
    };
    await expect(switchAdminAccountRole('PEER', client)).resolves.toEqual({ ok: true });
    await expect(switchAdminAccountRole('ADMIN', client)).resolves.toEqual({ ok: true });
    // Asli home screen route: /student, /expert, /admin naam ki
    // screen nahi hai, wahan Page Not Found aata tha.
    expect(panelRouteForRole('STUDENT')).toBe('/student/student-home');
    expect(panelRouteForRole('PEER')).toBe('/student/student-home');
    expect(panelRouteForRole('EXPERT')).toBe('/expert/expert-home');
    expect(panelRouteForRole('ADMIN')).toBe('/admin/admin-home');
  });

  it('switch safal hote hi guard ko naya type milta hai', async () => {
    const seen: string[] = [];
    const unsubscribe = subscribeProfileTypeChange((type) => seen.push(type));
    const client = {
      rpc: async (_name: string, args: { new_type: string }) => (
        { data: { type: args.new_type }, error: null }
      ),
    };
    await switchAdminAccountRole('EXPERT', client);
    unsubscribe();
    await switchAdminAccountRole('ADMIN', client);
    expect(seen).toEqual(['EXPERT']);
  });

  it('database: dusra Admin band, khud ka role sirf admin account', () => {
    expect(sql).toContain('set_admin_account_role');
    expect(sql).toContain('Only the Calm Space admin account can be ADMIN');
    expect(sql).toContain('You cannot change your own role');
  });
});
