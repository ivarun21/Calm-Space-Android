import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

describe('Admin Setting tab testing marker (Varun, 25 Dec 2026)', () => {
  it('Admin tab par Settings ki jagah Setting dikhta hai, dono tab bar mein', () => {
    expect(read('components/PanelTabBar.tsx')).toContain(
      "{ key: 'settings', label: 'Setting', icon: 'settings'",
    );
    expect(read('src/features/admin/screens/AdminHomeScreen.tsx')).toContain(
      "{ key: 'settings', label: 'Setting', icon: 'settings'",
    );
  });

  it('Student aur Expert tab par Settings waisa hi hai', () => {
    const panel = read('components/PanelTabBar.tsx');
    expect(panel.match(/label: 'Settings'/g)).toHaveLength(2);
  });
});
