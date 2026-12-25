import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('admin community tabs 2026-12-25', () => {
  it('Community Posts me Reported Posts / Phone Updates tabs nahi dikhte', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    // Tabs sirf tab render hote hain jab posts wala view khula na ho.
    expect(home).toContain("{moderationTab !== 'posts' && (");
    expect(home.indexOf("{moderationTab !== 'posts' && ("))
      .toBeLessThan(home.indexOf('styles.modTabs'));
  });

  it('Moderation me Reported Posts aur Phone Updates rehte hain, Experts gaya', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain(
      "[['reports', 'Reported Posts'], ['phones', 'Phone Updates']]",
    );
    // Neeche wala Moderation tab reports kholta hai, tabs ke saath.
    expect(home).toContain("setModerationTab('reports'); setActiveTab('BuddyConnect')");
    expect(home).toContain('<ContentReports />');
  });
});
