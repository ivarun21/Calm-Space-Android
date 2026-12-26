import * as fs from 'fs';
import * as path from 'path';
import { cleanBio, roleLabel } from '@/lib/profileBio';
import { PUBLIC_PROFILE_COLUMNS } from '@/lib/publicProfiles';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('profile bio helpers', () => {
  it('trims bio and treats empty as blank', () => {
    expect(cleanBio('  hello  ')).toBe('hello');
    expect(cleanBio('   ')).toBe('');
    expect(cleanBio(null)).toBe('');
    expect(cleanBio(undefined)).toBe('');
    expect(cleanBio(42)).toBe('');
  });

  it('labels every role the same way', () => {
    expect(roleLabel('STUDENT')).toBe('Student');
    expect(roleLabel('peer')).toBe('Peer Listener');
    expect(roleLabel('EXPERT')).toBe('Expert');
    // Admin normal user ko Support Team dikhta hai, har jagah ek jaisa.
    expect(roleLabel('ADMIN')).toBe('Support Team');
    expect(roleLabel('')).toBe('');
    expect(roleLabel(null)).toBe('');
  });

  it('public profile columns include bio but no private fields', () => {
    expect(PUBLIC_PROFILE_COLUMNS).toContain('bio');
    expect(PUBLIC_PROFILE_COLUMNS).not.toContain('email');
    expect(PUBLIC_PROFILE_COLUMNS).not.toContain('phone');
    expect(PUBLIC_PROFILE_COLUMNS).not.toContain('date_of_birth');
  });
});

describe('bio visible in settings and chat', () => {
  it('settings bio input loads the saved bio', () => {
    const section = read('components/settings/AccountSettingsSection.tsx');
    expect(section).toContain('setBio(profile.bio ?? \'\')');
  });

  it('all settings screens show the saved bio', () => {
    for (const file of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertPersonalSettingsScreen.tsx',
    ]) {
      expect(read(file)).toContain('No bio yet');
    }
    // Admin settings mein profile info card nahi hai; saved bio
    // Account section ke bio input mein dikhta/edit hota hai.
    const admin = read('src/features/admin/screens/AdminSettingsScreen.tsx');
    expect(admin).toContain('<AccountSettingsSection');
    expect(admin).toContain('profile={adminProfile?.id === adminId ? adminProfile : null}');
  });

  it('both chat headers show bio and open the profile popup', () => {
    for (const file of [
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx',
    ]) {
      const src = read(file);
      expect(src).toContain('ProfileBioSheet');
      expect(src).toContain('headerBio');
      expect(src).toContain('setBioSheetOpen(true)');
    }
  });

  it('popup shows name, role, bio or No bio', () => {
    const sheet = read('components/chat/ProfileBioSheet.tsx');
    expect(sheet).toContain('No bio');
    expect(sheet).toContain('roleLabel');
    expect(sheet).toContain('ChatAvatar');
  });
});
