import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('Phone Updates logout detail (Varun, 25 Dec 2026)', () => {
  const screen = read('components/admin/PhoneUpdates.tsx');
  const logout = read('lib/sessionLogout.ts');
  const sql = read(
    'supabase/migrations/20261225_phone_logout_detail_hide.sql',
  );

  it('logout ke baad email aur registration nahi dikhta', () => {
    expect(screen).toContain(
      "device.is_logged_in !== false && device.user_email",
    );
    expect(screen).toContain(
      'device.is_logged_in !== false && device.registration_number != null',
    );
    expect(screen).toContain("'Account: Logged out'");
  });

  it('search me bhi logged out account nahi aata', () => {
    expect(screen).toContain('loggedOut ? null : device.user_name');
    expect(screen).toContain('loggedOut ? null : device.user_email');
  });

  it('signOut se pehle phone list se account hat-ta hai', () => {
    const markAt = logout.indexOf('markPhoneLoggedOut()');
    const signOutAt = logout.indexOf('supabase.auth.signOut()');
    expect(markAt).toBeGreaterThan(-1);
    expect(markAt).toBeLessThan(signOutAt);
  });

  it('SQL logged out detail saaf karta hai aur list me nahi deta', () => {
    expect(sql).toContain('mark_phone_logged_out');
    expect(sql).toContain('user_name = null');
    expect(sql).toContain('case when d.is_logged_in then d.user_name end');
    expect(sql).toContain('case when d.is_logged_in then d.user_email end');
  });
});
