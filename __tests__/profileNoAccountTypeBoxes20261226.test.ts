import { readFileSync } from 'fs';
import { join } from 'path';

// Varun, 26 Dec 2026: Profile par Registration No. aur Account Type
// wale do box nahi dikhne chahiye. Registration neeche Profile
// Information mein ek hi baar rahega, account type kahin nahi.
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('profile boxes removed', () => {
  it('student/peer profile has no registration or account type box', () => {
    const src = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(src).not.toContain('Account Type');
    expect(src).not.toContain('Registration No.');
    expect(src).not.toContain('styles.statCard');
    expect(src).not.toContain('roleLabel');
    // Neeche wala registration ek hi baar.
    expect(src.split("'Registration Number'")).toHaveLength(2);
  });

  it('expert and admin profile/settings show no account type', () => {
    for (const p of [
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminPersonalSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      expect(read(p)).not.toContain('Account Type');
    }
  });
});
