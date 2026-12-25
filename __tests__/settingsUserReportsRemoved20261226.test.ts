import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Settings se duplicate User Reports hata (26 Dec 2026)', () => {
  it('Settings me ContentReports nahi hai', () => {
    const settings = read('src/features/admin/screens/AdminSettingsScreen.tsx');
    expect(settings).not.toContain('ContentReports');
    expect(settings).not.toContain('User Reports');
  });

  it('Moderation me Reported Posts wala ContentReports waisa hi hai', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('<ContentReports />');
    expect(home).toContain("label: 'Reported Posts'");
  });
});
