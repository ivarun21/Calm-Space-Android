import { readFileSync } from 'fs';
import { join } from 'path';
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
describe('Learning Support Home par', () => {
  it('Community Posts row ke neeche aur SOS card se upar', () => {
    const o = read('components/admin/AdminOverview.tsx');
    expect(o.indexOf('Community Posts')).toBeLessThan(o.indexOf('>Learning Support</Text>'));
    expect(o.indexOf('>Learning Support</Text>')).toBeLessThan(o.indexOf('Emergency Alerts'));
    expect(read('src/features/admin/screens/AdminHomeScreen.tsx')).toContain("router.push('/admin/learning'");
  });
  it('App Settings mein nahi', () => {
    expect(read('src/features/admin/screens/AdminAppSettingsScreen.tsx')).not.toContain('Learning Support');
  });
});
