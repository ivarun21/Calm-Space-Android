import * as fs from 'fs';
import * as path from 'path';

describe('Karm Support title', () => {
  it('student support screen par Karm Support dikhta hai', () => {
    const source = fs.readFileSync(
      path.join(__dirname, '..', 'src/features/student/screens/StudentCalmScreen.tsx'),
      'utf8',
    );
    expect(source).toContain('>Karm Support<');
    expect(source).not.toContain('>Student Support<');
  });
});
