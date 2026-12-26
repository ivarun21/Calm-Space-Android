import * as fs from 'fs';
import * as path from 'path';

describe('CALM Support title', () => {
  it('student support screen par CALM Support dikhta hai', () => {
    const source = fs.readFileSync(
      path.join(__dirname, '..', 'src/features/student/screens/StudentCalmScreen.tsx'),
      'utf8',
    );
    expect(source).toContain('>CALM Support<');
    expect(source).not.toContain('>Karm Support<');
    expect(source).not.toContain('>Student Support<');
  });
});
