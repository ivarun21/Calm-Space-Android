import { readFileSync } from 'fs';
import { join } from 'path';
import {
  switchAdminAccountRole, switchRoleErrorMessage,
} from '@/lib/adminRoleSwitch';

const sql = readFileSync(
  join(
    process.cwd(),
    'supabase/migrations/20261224_admin_self_role_switch_permanent_fix.sql',
  ),
  'utf8',
);

describe('admin self role switch permanent fix', () => {
  it('Student se wapas Admin RPC se', async () => {
    const client = {
      rpc: async (_name: string, args: { new_type: string }) => (
        { data: { id: 'admin-id', type: args.new_type }, error: null }
      ),
    };
    await expect(switchAdminAccountRole('ADMIN', client))
      .resolves.toEqual({ ok: true });
  });

  it('purana khaali jawab ho to profile padh kar pakka', async () => {
    // Purana RPC void return karta tha: role badal jaane par bhi
    // app "Role not changed" dikha deta tha.
    const client = {
      rpc: async () => ({ data: null, error: null }),
      auth: {
        getUser: async () => ({ data: { user: { id: 'admin-id' } } }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { type: 'ADMIN' } }),
          }),
        }),
      }),
    };
    await expect(switchAdminAccountRole('ADMIN', client))
      .resolves.toEqual({ ok: true });
  });

  it('rok ki wajah saaf English mein, generic nahi', async () => {
    const client = {
      rpc: async () => ({
        data: null,
        error: {
          message: 'Only the Calm Space admin account can switch its own role',
        },
      }),
    };
    await expect(switchAdminAccountRole('ADMIN', client)).resolves.toEqual({
      ok: false,
      error: 'Only the Support Team account can switch its own role.',
    });
    expect(switchRoleErrorMessage({ code: 'PGRST202', message: 'x' }))
      .toContain('not switched on yet');
  });

  it('SQL: saari purani paratein sahi kram mein', () => {
    // Purana return type alag ho to drop karke naya RPC.
    expect(sql).toContain(
      'drop function if exists public.set_admin_account_role(text);',
    );
    expect(sql).toContain(
      'drop function if exists public.admin_set_user_role(uuid, text);',
    );
    // Dusri ADMIN row STUDENT, unique index ki takkar khatm.
    expect(sql).toContain("set type = 'STUDENT'");
    expect(sql).toContain('profiles_only_one_admin_idx');
    // Admin account ka type badal sakta hai, pehchan band hai.
    expect(sql).toContain('Only the Calm Space admin account can be ADMIN');
    expect(sql).not.toContain("new.type::text <> 'ADMIN'");
    // Khuli policy gayi, sirf apni row + admin role/block.
    expect(sql).toContain(
      'drop policy if exists "Admins can update any profile"',
    );
    expect(sql).toContain('profiles_update_own_only');
    expect(sql).toContain('profiles_update_admin_role_block');
    // Expert block wala raasta waise ka waisa.
    expect(sql).toContain("coalesce(v_caller_type, '') <> 'EXPERT'");
    // Wapas ADMIN samet chaaro role.
    expect(sql).toContain(
      "new_type not in ('ADMIN', 'EXPERT', 'PEER', 'STUDENT')",
    );
  });
});
