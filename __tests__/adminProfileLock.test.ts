import { readFileSync } from 'fs';
import { join } from 'path';

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261220_admin_and_profile_lock.sql'),
  'utf8',
);

describe('admin + profile sakht lock (20 Dec)', () => {
  it('ek hi ADMIN: index, auth email jaanch, delete band', () => {
    expect(sql).toContain('profiles_only_one_admin_idx');
    expect(sql).toContain("from auth.users where id = new.id");
    expect(sql).toContain('cannot be deleted');
  });

  it('personal details sirf khud, role/block admin RPC se', () => {
    expect(sql).toContain('PROFILE_DETAILS_ONLY_OWNER_CAN_CHANGE');
    expect(sql).toContain('profiles_update_own_only');
    expect(sql).toContain("v_key not in ('type', 'is_admin_blocked'");
  });
});
