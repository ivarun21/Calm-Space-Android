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
    expect(s).not.toContain('Profile Information');
    expect(s).not.toContain('Edit your profile photo');
  });

  it('Personal Settings par Profile Information aur Edit Profile button', () => {
    expect(page).toContain("initialView = 'profile'");
    expect(page).toContain('Profile Information');
    expect(page).toContain('accessibilityLabel="Edit Profile"');
    expect(page).toContain("router.push('/expert/personal-settings-edit'");
    expect(page).toContain('Edit your profile photo');
    expect(page).not.toContain('Expert Information');
    expect(page).not.toContain('setEditing');
    expect(page).toContain('<BackButton');
    expect(page).toContain('panel="expert" active="settings"');
  });

  it('Edit Profile alag page, save karke wapas updated information', () => {
    expect(page).toContain("view === 'edit'");
    expect(page).toContain('section="edit"');
    expect(page).toContain('onSaved={async () => {');
    expect(page).toContain('await refetchProfile()');
    expect(page).toContain('goBack();');
    const account = read('components/settings/AccountSettingsSection.tsx');
    expect(account).toContain('onSaved?: () => void | Promise<void>');
    expect(account).toContain('if (onSaved) await onSaved();');
    const api = read('api/Profile.ts');
    expect(api).toContain("queryClient.setQueryData(['profile', variables.id], updated);");
  });

  it('SOS, Need Help aur Export main Settings par hi rahe', () => {
    expect(s).toContain('section="prefs"');
    expect(page).not.toContain('section="prefs"');
  });

  it('route files Personal Settings aur Edit Profile alag kholti hain', () => {
    const route = read('app/expert/(settings)/personal-settings.tsx');
    expect(route).toContain('ExpertPersonalSettingsScreen');
    expect(route).toContain('initialView="profile"');
    const editRoute = read('app/expert/(settings)/personal-settings-edit.tsx');
    expect(editRoute).toContain('initialView="edit"');
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('expert/(settings)/personal-settings');
    expect(layout).toContain('expert/(settings)/personal-settings-edit');
  });
});
