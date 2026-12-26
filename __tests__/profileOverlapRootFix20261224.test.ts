import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Settings cards Profile par overlap ho rahi thi kyunki
// Settings/Profile/Edit ek hi screen ke andar view swap the.
// Root fix: teeno alag route screens, koi view swap nahi.
describe('profile overlap root fix', () => {
  it('Student Profile aur Edit Profile alag route screens hain', () => {
    expect(existsSync(join(process.cwd(), 'app/student/(settings)/student-profile.tsx'))).toBe(true);
    expect(existsSync(join(process.cwd(), 'app/student/(settings)/student-profile-edit.tsx'))).toBe(true);
    expect(read('app/student/(settings)/student-profile.tsx')).toContain('initialView="profile"');
    expect(read('app/student/(settings)/student-profile-edit.tsx')).toContain('initialView="edit"');
  });

  it('Student Settings ke andar view swap nahi hota', () => {
    const screen = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(screen).not.toContain('setView');
    expect(screen).toContain('const view = initialView;');
    expect(screen).toContain("router.push('/student/student-profile' as never)");
    expect(screen).toContain("router.push('/student/student-profile-edit' as never)");
  });

  it('sab panel Settings root opaque hai, neeche wali screen nahi dikhti', () => {
    for (const p of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      const src = read(p);
      const start = src.indexOf('container: {');
      const container = src.slice(start, src.indexOf('},', start));
      expect(container).toContain("backgroundColor: '#F0E7FA'");
      expect(container).not.toContain("'transparent'");
    }
  });
});
