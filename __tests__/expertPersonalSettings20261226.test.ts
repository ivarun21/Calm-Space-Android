import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Expert Personal Settings (26 Dec 2026)', () => {
  const s = read('src/features/expert/screens/ExpertSettingsScreen.tsx');
  const page = read('src/features/expert/screens/ExpertPersonalSettingsScreen.tsx');

  it('main Settings par Personal Settings button, button ke aage DP', () => {
    expect(s).toContain("router.push('/expert/personal-settings'");
    expect(s).toContain('buttonDp');
    expect(s.indexOf('Personal Settings')).toBeLessThan(s.indexOf('<MfaSettingsSection'));
    // Profile details/edit main Settings par nahi bache
    expect(s).not.toContain('Expert Information');
    expect(s).not.toContain('Edit your profile photo');
  });

  it('alag page par Edit button aur user details', () => {
    expect(page).toContain('accessibilityLabel="Edit"');
    expect(page).toContain('setEditing');
    expect(page).toContain('Expert Information');
    expect(page).toContain('section="edit"');
    expect(page).toContain('Edit your profile photo');
    expect(page).toContain('<BackButton');
    expect(page).toContain('panel="expert" active="settings"');
  });

  it('SOS, Need Help aur Export main Settings par hi rahe', () => {
    expect(s).toContain('section="prefs"');
    expect(page).not.toContain('section="prefs"');
  });

  it('route file Personal Settings page kholti hai', () => {
    const route = read('app/expert/(settings)/personal-settings.tsx');
    expect(route).toContain('ExpertPersonalSettingsScreen');
  });
});
