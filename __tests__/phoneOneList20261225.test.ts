import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Varun (25 Dec 2026): user ko kabhi pata na lage phone ki
// detail/code gaya hai. Sirf login wale phone dikhen, logout
// wala hata do. Online aur All Phone alag section mat banao,
// ek hi list me status online dikhao. Jo phone list me aa
// gaya woh kabhi list se jaye nahi.
describe('Phone Updates: ek list, logout par account hate', () => {
  it('ek hi list hai, status usi me dikhta hai', () => {
    const tab = read('components/admin/PhoneUpdates.tsx');
    expect(tab).toContain('All Phones');
    expect(tab).not.toContain('Online Now (');
    expect(tab).toContain('Logged out');
    expect(tab).toContain('Online {online.length}');
  });

  it('logout par account hat-ta hai, phone rehta hai', () => {
    const device = read('lib/phoneDevice.ts');
    expect(device).toContain('mark_phone_logged_out');
    const usage = read('lib/appUsage.ts');
    expect(usage).toContain('markPhoneLoggedOut');
    const sql = read('supabase/migrations/20261225_phone_one_list.sql');
    expect(sql).toContain('mark_phone_logged_out');
    expect(sql).toContain('is_logged_in = false');
    expect(sql).not.toContain('delete from public.phone_devices');
  });

  it('user ko kuch nahi dikhta, list sirf login wale phone ki', () => {
    const device = read('lib/phoneDevice.ts');
    expect(device).toContain('User ko kabhi pata nahi');
    expect(device).not.toContain('Toast');
    const sql = read('supabase/migrations/20261225_phone_one_list.sql');
    expect(sql).toContain('from public.phone_devices d');
    expect(sql).toContain('public.is_admin()');
  });
});
