import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Varun (25 Dec 2026): database ke saare users, abhi ke aur
// aage ke, jinke phone me updated version hai auto detect ho,
// saare phone ki list aaye, kaunsa device login hai, kab login
// kiya tha. Abhi itna hi.
describe('Phone Updates: saare users, version aur login time', () => {
  it('list me saare user, version aur last login dikhta hai', () => {
    const tab = read('components/admin/PhoneUpdates.tsx');
    expect(tab).toContain('All Users & Phones');
    expect(tab).toContain('Last login:');
    expect(tab).toContain('Latest update');
    expect(tab).toContain('No phone detected yet');
    expect(tab).toContain('device_model');
    expect(tab).toContain('Account: {device.user_name');
  });

  it('phone version aur update id bhejta hai, login alag mark hota hai', () => {
    const device = read('lib/phoneDevice.ts');
    expect(device).toContain('p_app_version');
    expect(device).toContain('p_update_id');
    expect(device).toContain('p_is_login');
    const usage = read('lib/appUsage.ts');
    expect(usage).toContain('registerPhoneDevice(true)');
  });

  it('SQL: saare profiles, bina phone wale bhi, login time save', () => {
    const sql = read('supabase/migrations/20261225_phone_all_users.sql');
    expect(sql).toContain('from public.profiles p');
    expect(sql).toContain('left join public.phone_devices');
    expect(sql).toContain('last_login_at');
    expect(sql).toContain('app_version');
    expect(sql).toContain('update_id');
    expect(sql).toContain('public.is_admin()');
  });
});
