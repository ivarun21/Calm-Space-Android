import * as fs from 'fs';
import * as path from 'path';
import { resolveProfilePictureIndex } from '@/lib/chatAvatar';
import { isValidProfilePhotoIndex, rememberProfilePhotoIndex, stableProfilePictureIndex } from '@/lib/profilePhotoStorage';
import {
  AVATAR_COLORS, AVATAR_EMOJIS, AVATAR_SUGGESTIONS,
  decodeCustomAvatar, emojiBackgroundIndex, encodeEmojiAvatar, encodeMonogramAvatar,
} from '@/lib/avatarCustom';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('avatar tab (reference defaults)', () => {
  it('reference ke 14 colour, 11 emoji, 16 suggestion hain', () => {
    expect(AVATAR_COLORS).toHaveLength(14);
    expect(AVATAR_EMOJIS.map((e) => e.emoji)).toEqual(
      ['😂', '❤️', '😍', '😒', '👌', '☺️', '😊', '😘', '😭', '😩', '💕']);
    expect(AVATAR_SUGGESTIONS).toHaveLength(16);
  });
  it('emoji + colour code wapas wahi khulta hai', () => {
    const code = encodeEmojiAvatar(2, 8);
    expect(decodeCustomAvatar(code)).toMatchObject({ kind: 'emoji', emoji: '😍', backgroundIndex: 8 });
    expect(decodeCustomAvatar(encodeEmojiAvatar(0, emojiBackgroundIndex(0)))).toMatchObject({ emoji: '😂' });
  });
  it('monogram font/weight/colour sync hota hai, preset photo alag hai', () => {
    expect(decodeCustomAvatar(encodeMonogramAvatar(2, '600', 7)))
      .toMatchObject({ kind: 'monogram', font: 2, weight: '600', backgroundIndex: 7 });
    expect(decodeCustomAvatar(5)).toBeNull();
    expect(decodeCustomAvatar(99999)).toBeNull();
  });
  it('avatar database code har device/panel mein waisa hi khulta hai', () => {
    const code = encodeEmojiAvatar(2, 8);
    expect(isValidProfilePhotoIndex(code, 20)).toBe(true);
    expect(resolveProfilePictureIndex(code, 20)).toBe(code);
    rememberProfilePhotoIndex('avatar-sync-user', code);
    expect(stableProfilePictureIndex('avatar-sync-user', null, 20)).toBe(code);
    const profileApi = read('api/Profile.ts');
    expect(profileApi).toContain('profile_picture_index: data.profilePictureIndex');
    expect(profileApi).toContain("refetchOnWindowFocus: 'always'");
    expect(read('src/providers/QueryProvider.tsx')).toContain("table: 'profiles'");
  });
  it('Edit Profile chooser mein Avatar tab hai, sab panel ek hi chooser', () => {
    const chooser = read('components/settings/ProfilePhotoChooser.tsx');
    expect(chooser).toContain("'avatar'");
    expect(chooser).toContain("'photo'");
    // Stale-base overwrite se PanelTabBar import wapas aaya tha aur
    // OTA export fail hua tha; fixed bar root layout mein hi hai.
    for (const f of ['src/features/student/screens/StudentSettingsScreen.tsx','src/features/expert/screens/ExpertPersonalSettingsScreen.tsx','src/features/expert/screens/ExpertSettingsScreen.tsx','src/features/admin/screens/AdminSettingsScreen.tsx','src/features/admin/screens/AdminPersonalSettingsScreen.tsx']) expect(read(f)).not.toContain('PanelTabBar');
    expect(chooser).toContain('Background Color');
    expect(chooser).toContain('Suggestions');
    expect(read('src/features/student/screens/StudentSettingsScreen.tsx')).toContain('ProfilePhotoChooser');
    expect(read('src/features/expert/screens/ExpertPersonalSettingsScreen.tsx')).toContain('ProfilePhotoChooser');
    expect(read('components/chat/ChatAvatar.tsx')).toContain('ProfileAvatar');
  });
});
