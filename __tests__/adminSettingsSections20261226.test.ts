import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Admin Settings sections (26 Dec 2026)', () => {
  const s = read('src/features/admin/screens/AdminSettingsScreen.tsx');
  it('Personal Settings sabse upper, phir App Settings', () => {
    expect(s.indexOf('Personal Settings')).toBeGreaterThan(-1);
    expect(s.indexOf('Personal Settings')).toBeLessThan(s.indexOf('App Settings'));
  });
  it('Data Cleanup button ke andar section khulta hai', () => {
    expect(s).toContain('setShowCleanup');
    expect(s).toContain('{showCleanup ? <DataCleanupSection /> : null}');
    expect(s.indexOf('App Settings')).toBeLessThan(s.indexOf('Data Cleanup'));
  });
  it('Admin Settings me Need Help aur SOS nahi', () => {
    expect(s).toContain('hideHelpSos');
    const account = read('components/settings/AccountSettingsSection.tsx');
    expect(account).toContain('{!hideHelpSos && (<>');
  });
});
