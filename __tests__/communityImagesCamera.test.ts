import * as fs from 'fs';
import * as path from 'path';

// Community images square + poori dikhe, cut na ho; Create New Post
// mein gallery ke saath camera photo/video bhi (Varun, 20 Dec 2026).
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('community images square, cut nahi', () => {
  it('student feed image square contain hai', () => {
    const feed = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(feed).toContain("width: '78%'");
    expect(feed).toContain('aspectRatio: 1');
    expect(feed).toContain('contentFit="contain"');
    expect(feed).not.toContain('height: 200');
  });

  it('expert aur admin feed image square contain hai', () => {
    for (const rel of [
      'components/expert/ExpertCommunityTab.tsx',
      'components/admin/CommunityPostCard.tsx',
      'components/community/CommunityMediaPreview.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('resizeMode="contain"');
      expect(src).toContain('aspectRatio: 1');
      expect(src).not.toContain('resizeMode="cover"');
    }
  });
});

describe('create new post camera option', () => {
  it('camera photo aur video dono capture hote hain, permission ke saath', () => {
    const lib = read('lib/communityMedia.ts');
    expect(lib).toContain('captureCommunityMedia');
    expect(lib).toContain('requestCameraPermissionsAsync');
    expect(lib).toContain('launchCameraAsync');
    expect(lib).toContain("kind === 'video' ? ['videos'] : ['images']");
    expect(lib).toContain('launchImageLibraryAsync');
  });

  it('gallery, camera photo, camera video teeno buttons hain', () => {
    const buttons = read('components/community/CommunityMediaSourceButtons.tsx');
    expect(buttons).toContain('Gallery');
    expect(buttons).toContain('Camera Photo');
    expect(buttons).toContain('Camera Video');
  });

  it('student, expert, admin composer mein camera laga hai', () => {
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx'))
      .toContain('CommunityMediaSourceButtons');
    expect(read('components/admin/modals/PostModal.tsx'))
      .toContain('onCaptureMedia');
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx'))
      .toContain('handleCaptureMedia');
    expect(read('src/features/admin/screens/AdminHomeScreen.tsx'))
      .toContain('handleCaptureMedia');
  });

  it('app.json mein camera permission band nahi hai', () => {
    const app = read('app.json');
    expect(app).not.toContain('"cameraPermission": false');
    expect(app).not.toContain('"microphonePermission": false');
    expect(app).toContain('NSCameraUsageDescription');
  });
});
