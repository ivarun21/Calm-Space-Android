import * as fs from 'fs';
import * as path from 'path';
const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');
describe('flicker + toast speed (29 Dec 2026)', () => {
  it('DP fallback random nahi, stable hai', () => {
    const home = read('src/features/student/screens/StudentHomeScreen.tsx');
    expect(home).toContain('resolveStableProfilePhoto');
    expect(home).not.toContain('facultyProfilePictureIndex(profile?.course, null');
    expect(read('lib/profilePhotoStorage.ts')).toContain('stableProfilePictureIndex');
  });
  it('logout toast safai se pehle, login toast purana hata kar', () => {
    expect(read('api/OtherMethods.ts')).toContain('signOutCurrentSession(announce)');
    expect(read('lib/sessionLogout.ts')).toContain('onSignedOut?.()');
    expect(read('src/features/auth/screens/LoginScreen.tsx')).toContain("Toast.hide();\n      Toast.show({ type: 'success', text1: 'Login successful'");
  });
  it('images par fade nahi', () => {
    expect(read('src/features/student/screens/StudentHomeScreen.tsx')).toContain('fadeDuration={0}');
  });
});
