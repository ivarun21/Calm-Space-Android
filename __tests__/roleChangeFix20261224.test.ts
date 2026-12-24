import { readFileSync } from 'fs';
import { join } from 'path';
import { changeUserRole, roleChangeErrorMessage } from '@/lib/adminUpdates';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
const ADMIN = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

describe('role change fix 24 Dec', () => {
  it('RPC live na ho to saaf wajah, generic try-again nahi', async () => {
    const client = {
      rpc: async () => ({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function' },
      }),
    };
    const result = await changeUserRole(ADMIN, USER, 'STUDENT', client);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not switched on/i);
  });

  it('guard ki rok saaf English mein', () => {
    expect(roleChangeErrorMessage({ message: 'PROFILE_DETAILS_ONLY_OWNER_CAN_CHANGE' }))
      .toMatch(/cannot be changed/i);
    expect(roleChangeErrorMessage({ message: 'Not allowed' }))
      .toMatch(/cannot be changed/i);
  });

  it('SQL file RPC, is_admin aur expert-block guard pakka karti hai', () => {
    const sql = read('supabase/migrations/20261224_admin_role_change_fix.sql');
    expect(sql).toContain('admin_set_user_role');
    expect(sql).toContain('is_admin()');
    expect(sql).toContain("'EXPERT'");
    expect(sql).not.toContain('admin_set_user_block');
  });
});
