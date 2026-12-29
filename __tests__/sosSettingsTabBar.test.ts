import { readFileSync } from 'fs';
import { join } from 'path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

describe('SOS + Settings par tab bar, back button nahi (sab panel)', () => {
  const screens: [string, string][] = [
    ['src/features/student/screens/StudentEmergencyScreen.tsx', "'/student/emergency'"],
    ['src/features/student/screens/StudentSettingsScreen.tsx', "'/student/student-setting'"],
    ['src/features/expert/screens/ExpertEmergencyScreen.tsx', "'/expert/emergency'"],
    ['src/features/expert/screens/ExpertSettingsScreen.tsx', "'/expert/expert-setting'"],
    ['src/features/admin/screens/AdminLocationScreen.tsx', "'/admin/location'"],
    ['src/features/admin/screens/AdminSettingsScreen.tsx', "'/admin/admin-setting'"],
  ];

  it.each(screens)('%s par fixed tab bar hai, BackButton nahi', (file, marker) => {
    const screen = read(file);
    // Bar ek hi hai root layout mein; screen mein alag bar nahi,
    // route fixed bar wali list mein hai.
    expect(screen).not.toContain('PanelTabBar');
    expect(read('lib/tabBarRoute.ts')).toContain(marker);
    expect(screen).not.toContain('BackButton');
    expect(screen).toContain('GLASS_TAB_BAR_SPACE');
  });

  it('SOS helpline number waise hi hain', () => {
    for (const file of [
      'src/features/student/screens/StudentEmergencyScreen.tsx',
      'src/features/expert/screens/ExpertEmergencyScreen.tsx',
    ]) {
      const screen = read(file);
      expect(screen).toContain('112');
      expect(screen).toContain('14416');
    }
  });

  it('home page tab param se wahi tab kholta hai', () => {
    expect(read('src/features/student/screens/StudentHomeScreen.tsx')).toContain('params.tab');
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx')).toContain('tabParam');
    expect(read('src/features/admin/screens/AdminHomeScreen.tsx')).toContain("tabParam === 'community'");
    const bar = read('components/FixedTabBar.tsx');
    expect(bar).toContain('homeTab');
    expect(bar).toContain("goHomeTab('/expert/expert-home', 'community')");
    expect(bar).toContain("goHomeTab('/admin/admin-home', 'logs')");
  });
});
