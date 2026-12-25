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
  it('Admin Settings me Need Help aur SOS nahi', () => {
    expect(s).toContain('hideHelpSos');
    const account = read('components/settings/AccountSettingsSection.tsx');
    expect(account).toContain('{!hideHelpSos && (<>');
  });
});
