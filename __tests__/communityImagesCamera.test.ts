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
    expect(feed).toContain('<SignedCommunityImage');
    expect(feed).not.toContain('height: 200');
  });

  it('expert aur admin feed image square contain hai', () => {
    for (const rel of [
      'components/expert/ExpertCommunityTab.tsx',
      'components/admin/CommunityPostCard.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('<SignedCommunityImage');
      expect(src).toContain('aspectRatio: 1');
      expect(src).not.toContain('resizeMode="cover"');
      expect(src).not.toContain('contentFit="cover"');
    }
    const preview = read('components/community/CommunityMediaPreview.tsx');
    expect(preview).toContain('resizeMode="contain"');
    expect(preview).toContain('aspectRatio: 1');
  });

  it('signed image contain hai, placeholder bhi utni hi square jagah leta hai', () => {
    // Asli contain shared SignedCommunityImage mein hai; signed URL
    // aane tak placeholder same style rakhta hai. Photo jaldi dikhe
    // isliye screen-size preview, stable cacheKey aur cache policy.
    const signed = read('components/community/SignedCommunityMedia.tsx');
    expect(signed).toContain('contentFit="contain"');
    expect(signed).toContain('COMMUNITY_IMAGE_WIDTH');
    expect(signed).toContain('cacheKey');
    expect(signed).toContain('cachePolicy="memory-disk"');
    const lib = read('lib/signedStorageUrl.ts');
    expect(lib).toContain('transform: { width, quality: 75');
    const feed = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(feed).toContain('ExpoImage.prefetch');
    expect(signed).not.toContain('cover');
    expect(signed).toContain("backgroundColor: '#EFE9FB'");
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

  // 21 Dec 2026: prebuild ke baad bhi "Camera permission is off".
  // Purani cameraPermission:false wali build ne manifest mein
  // tools:node="remove" chhod diya tha, non-clean prebuild use saaf
  // nahi karta. Permission ab explicit hai aur plugin har prebuild
  // par stale remove line hata deta hai.
  it('android permissions mein CAMERA aur RECORD_AUDIO explicit hain', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.android.permissions).toContain('android.permission.CAMERA');
    expect(app.expo.android.permissions).toContain('android.permission.RECORD_AUDIO');
    expect(app.expo.android.blockedPermissions).not.toContain('android.permission.CAMERA');
    expect(app.expo.android.blockedPermissions).not.toContain('android.permission.RECORD_AUDIO');
    expect(JSON.stringify(app.expo.plugins)).toContain('./plugins/withCameraPermission');
  });

  it('camera plugin stale tools:node remove saaf karke permission jodta hai', () => {
    const plugin = read('plugins/withCameraPermission.js');
    expect(plugin).toContain('withAndroidManifest');
    expect(plugin).toContain('android.permission.CAMERA');
    expect(plugin).toContain('android.permission.RECORD_AUDIO');
    const { applyCameraPermission } = require('../plugins/withCameraPermission');
    const manifest = {
      manifest: {
        $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
        'uses-permission': [
          { $: { 'android:name': 'android.permission.CAMERA', 'tools:node': 'remove' } },
          { $: { 'android:name': 'android.permission.INTERNET' } },
        ],
      },
    };
    const out = applyCameraPermission(manifest);
    const entries = out.manifest['uses-permission'];
    const camera = entries.filter(
      (e: any) => e.$['android:name'] === 'android.permission.CAMERA',
    );
    expect(camera).toHaveLength(1);
    expect(camera[0].$['tools:node']).toBeUndefined();
    expect(
      entries.some((e: any) => e.$['android:name'] === 'android.permission.RECORD_AUDIO'),
    ).toBe(true);
    expect(
      entries.some((e: any) => e.$['android:name'] === 'android.permission.INTERNET'),
    ).toBe(true);
  });

  it('permanent denial par dialog ki jagah Settings ka raasta dikhta hai', () => {
    const lib = read('lib/communityMedia.ts');
    expect(lib).toContain('getCameraPermissionsAsync');
    expect(lib).toContain('canAskAgain');
    expect(lib).toContain('Apps, Calm Space, Permissions and allow Camera');
  });
});
