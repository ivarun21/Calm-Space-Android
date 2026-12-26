import * as fs from 'fs';
import * as path from 'path';

// Varun (26 Dec 2026): Forgot Password screen par eye button,
// taaki New Password aur Confirm New Password visible ho sakein.
// Dono field ka apna toggle hai.
const root = path.join(__dirname, '..');

describe('Forgot Password eye button (26 Dec 2026)', () => {
  const screen = fs.readFileSync(
    path.join(root, 'src/features/auth/screens/ForgotPasswordScreen.tsx'),
    'utf8',
  );

  it('dono password field par eye toggle hai', () => {
    expect(screen).toContain('newPasswordVisible');
    expect(screen).toContain('confirmPasswordVisible');
    expect(screen).toContain('secureTextEntry={!visible}');
    expect(screen).toContain("'eye-off' : 'eye'");
    expect(screen).toContain('Show new password');
    expect(screen).toContain('Hide new password');
    expect(screen).toContain('Show confirm password');
    expect(screen).toContain('Hide confirm password');
  });

  it('password hamesha band nahi rehta', () => {
    expect(screen).not.toContain('secureTextEntry: true');
  });
});
