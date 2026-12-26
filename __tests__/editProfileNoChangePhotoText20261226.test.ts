import * as fs from 'fs';
import * as path from 'path';

describe('Edit Profile photo label', () => {
  it('photo ke neeche Change Photo text nahi dikhta, photo tap bacha hai', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/features/student/screens/StudentSettingsScreen.tsx'), 'utf8');
    expect(src).not.toContain('changePhotoText');
    expect(src).not.toContain("Change{'\\n'}Photo");
    expect(src).toContain('accessibilityLabel="Change Photo"');
    expect(src).toContain('setChoosePicModal(true)');
  });
});
