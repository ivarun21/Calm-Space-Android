import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Settings version footer (26 Dec 2026)', () => {
  const footer = read('components/settings/AppVersionFooter.tsx');
  const screens = [
    'src/features/student/screens/StudentSettingsScreen.tsx',
    'src/features/expert/screens/ExpertSettingsScreen.tsx',
    'src/features/admin/screens/AdminSettingsScreen.tsx',
  ];

  it('grey colour mein Version naam aur code, ek line mein', () => {
    expect(footer).toContain('currentAppVersion()');
    expect(footer).toContain('Version ${version.name} (${version.code})');
    expect(footer).toContain("color: '#8A84A3'");
    expect(footer).toContain('numberOfLines={1}');
  });

  it('Student/Peer, Expert aur Admin Settings mein Logout ke neeche hai', () => {
    for (const screen of screens) {
      const s = read(screen);
      expect(s).toContain("from '@/components/settings/AppVersionFooter'");
      expect(s.indexOf('<AppVersionFooter />')).toBeGreaterThan(s.indexOf('accessibilityLabel="Logout"'));
    }
  });
});
