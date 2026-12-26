import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Admin Settings sections (26 Dec 2026)', () => {
  const s = read('src/features/admin/screens/AdminSettingsScreen.tsx');
  it('Personal Settings sabse upper, phir App Settings button', () => {
    expect(s.indexOf('Personal Settings')).toBeGreaterThan(-1);
    expect(s.indexOf('Personal Settings')).toBeLessThan(s.indexOf('App Settings'));
    expect(s).toContain("router.push('/admin/app-settings'");
  });
  it('Data Cleanup Settings me extend nahi hota', () => {
    expect(s).not.toContain('setShowCleanup');
    expect(s).not.toContain('DataCleanupSection');
    expect(s).not.toContain('AppVersionSettingsSection');
  });
  it('Personal Settings ek button, button ke aage chhoti DP, top corner DP nahi', () => {
    expect(s).toContain("router.push('/admin/personal-settings'");
    expect(s).toContain('buttonDp');
    expect(s).not.toContain('cornerDp');
    expect(s).not.toContain('AccountSettingsSection');
    const page = read('src/features/admin/screens/AdminPersonalSettingsScreen.tsx');
    expect(page).toContain('cornerDp');
    expect(page).toContain('AccountSettingsSection');
  });
  it('Admin Settings me Need Help aur SOS nahi', () => {
    const page = read('src/features/admin/screens/AdminPersonalSettingsScreen.tsx');
    expect(page).toContain('hideHelpSos');
    const account = read('components/settings/AccountSettingsSection.tsx');
    expect(account).toContain('{!hideHelpSos && (<>');
  });

  it('Authenticator se Blocked Users tak Personal Settings se bahar main Settings par', () => {
    const page = read('src/features/admin/screens/AdminPersonalSettingsScreen.tsx');
    for (const gone of ['MfaSettingsSection', 'PasskeySettingsSection', 'BlockedUsersSection', 'Change Password']) {
      expect(page).not.toContain(gone);
    }
    // Profile/account Personal Settings page par hi bacha hai
    expect(page).toContain('AccountSettingsSection');
    // Admin panel me Change Password button nahi hai (26 Dec 2026)
    expect(s).not.toContain('Change Password');
    expect(s).not.toContain('/admin/change-password');
    // Main Settings par wahi order: Authenticator, Passkey, Blocked Users
    const order = ['<MfaSettingsSection', '<PasskeySettingsSection', '<BlockedUsersSection']
      .map((x) => s.indexOf(x));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Personal Settings button ke baad, App Settings se pehle
    expect(order[0]).toBeGreaterThan(s.indexOf('Personal Settings'));
    expect(order[3]).toBeLessThan(s.indexOf('App Settings'));
  });
});
