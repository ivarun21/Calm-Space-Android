import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('admin users simplify 2026-12-24', () => {
  const home = read('src/features/admin/screens/AdminHomeScreen.tsx');

  it('Users ke andar All Users / Emergency Escalations sub-tab nahi', () => {
    expect(home).not.toContain('Emergency Escalations');
    expect(home).not.toContain("'All Users'");
    expect(home).not.toContain('safetyTab');
  });

  it('SOS Locations, Help Messages & Reports, Account Review cards nahi', () => {
    expect(home).not.toContain('SOS Locations');
    expect(home).not.toContain('Help Messages & Reports');
    expect(home).not.toContain('Account Review');
  });

  it('Users khulte hi upar search bar, phir saare users', () => {
    const usersSection = home.slice(home.indexOf("homeSection === 'overview'"));
    expect(usersSection.indexOf('styles.searchContainer'))
      .toBeLessThan(usersSection.indexOf('<AdminUserCard'));
    expect(home).toContain('placeholder="Search users or ID"');
    // Users tab par purana type filter saaf, taaki saare users dikhen.
    expect(home).toContain("if (section === 'users') { setUserTypeFilter(null);");
    expect(home).not.toContain('AdminStatsRow');
  });

  it('Overview / Users / Mood bade tabs waise hi hain', () => {
    expect(home).toContain("(['overview', 'users', 'mood'] as const)");
  });
});
