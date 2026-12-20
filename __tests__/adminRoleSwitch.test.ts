import { readFileSync } from 'fs';
import { join } from 'path';
import {
  isAdminAccountEmail, panelRouteForRole, switchAdminAccountRole,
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
    expect(panelRouteForRole('PEER')).toBe('/student');
    expect(panelRouteForRole('ADMIN')).toBe('/admin');
  });

  it('database: dusra Admin band, khud ka role sirf admin account', () => {
    expect(sql).toContain('set_admin_account_role');
    expect(sql).toContain('Only the Calm Space admin account can be ADMIN');
    expect(sql).toContain('You cannot change your own role');
  });
});
