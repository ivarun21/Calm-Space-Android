import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Logout button arrow nahi (26 Dec 2026)', () => {
  it('Admin Settings Logout ke aage arrow nahi, baaki arrow same', () => {
    const s = read('src/features/admin/screens/AdminSettingsScreen.tsx');
    const logout = s.slice(s.indexOf('onPress={handleLogout}'));
    expect(logout).not.toContain('chevron-forward');
    expect(s.split('chevron-forward').length - 1).toBe(2);
  });
});
