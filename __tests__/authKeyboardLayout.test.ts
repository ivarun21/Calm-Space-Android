import * as fs from 'fs';
import * as path from 'path';

// Regression guard for the login modal jump/blink: Android already resizes
// the window for the keyboard (softwareKeyboardLayoutMode "resize"), so a
// KeyboardAvoidingView with behavior="height" on Android double-compensates
// and the centred modal oscillates up/down while typing.

const root = path.join(__dirname, '..');

const AUTH_SCREENS = [
  'src/features/auth/screens/LoginScreen.tsx',
  'src/features/auth/screens/StudentRegisterScreen.tsx',
  'src/features/auth/screens/ResetPasswordScreen.tsx',
  'src/features/auth/screens/ForgotPasswordScreen.tsx',
];

describe('auth keyboard layout', () => {
  it.each(AUTH_SCREENS)('%s does not use behavior="height" on Android', (rel) => {
    const source = fs.readFileSync(path.join(root, rel), 'utf8');
    expect(source).not.toMatch(/Platform\.OS === 'ios' \? 'padding' : 'height'/);
    expect(source).toMatch(/Platform\.OS === 'ios' \? 'padding' : undefined/);
  });

  it('login screen moves above the keyboard like register does', () => {
    const login = fs.readFileSync(
      path.join(root, 'src/features/auth/screens/LoginScreen.tsx'), 'utf8');
    // Edge-to-edge Android par window resize nahi hoti: manual inset
    // + focus-scroll hi email/password ko keyboard ke upar rakhta hai.
    expect(login).toContain('useKeyboardSafeScroll');
    expect(login).toContain('paddingBottom: keyboardInset');
    expect(login.match(/onFocus=\{scrollFocusedIntoView\}/g)).toHaveLength(2);
  });

  it('forgot password and register stay above the keyboard', () => {
    const forgot = fs.readFileSync(
      path.join(root, 'src/features/auth/screens/ForgotPasswordScreen.tsx'), 'utf8');
    expect(forgot).toContain('useKeyboardSafeScroll');
    expect(forgot).toContain('paddingBottom: keyboardInset');
    expect(forgot).toContain('scrollPaddingAboveKeyboard(28, keyboardInset)');
    expect(forgot).toContain('onFocus={scrollFocusedIntoView}');
    // Note peela nahi, Back to Log-In ke neeche, saade shabd.
    expect(forgot).not.toContain('#FFF4D6');
    expect(forgot).not.toContain('encrypted');
    expect(forgot.indexOf('Back to Log-In'))
      .toBeLessThan(forgot.indexOf('A small note'));
    const register = fs.readFileSync(
      path.join(root, 'src/features/auth/screens/StudentRegisterScreen.tsx'), 'utf8');
    expect(register).toContain('paddingBottom: keyboardInset');
    expect(register.match(/onFocus=\{scrollFocusedIntoView\}/g)).toHaveLength(5);
    // PIN register form mein nahi, account banne ke baad screen par.
    expect(register).not.toContain('Set Your Security PIN');
    expect(register).toContain("router.replace('/student/student-home')");
  });

  it('medical disclaimer only on Login, Terms and Help', () => {
    const withDisclaimer = [
      'src/features/auth/screens/LoginScreen.tsx',
      'src/features/legal/screens/TermsScreen.tsx',
      'src/features/public/screens/HelpScreen.tsx',
    ];
    for (const rel of withDisclaimer) {
      expect(fs.readFileSync(path.join(root, rel), 'utf8'))
        .toContain('<MedicalDisclaimer />');
    }
    const withoutDisclaimer = [
      'src/features/auth/screens/StudentRegisterScreen.tsx',
      'src/features/student/screens/PeerScreen.tsx',
      'src/features/shared/screens/LearningSupportScreen.tsx',
      'components/student/modals/BookingModal.tsx',
    ];
    for (const rel of withoutDisclaimer) {
      expect(fs.readFileSync(path.join(root, rel), 'utf8'))
        .not.toContain('MedicalDisclaimer');
    }
  });

  it('pins Android softwareKeyboardLayoutMode to resize', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
    expect(appJson.expo.android.softwareKeyboardLayoutMode).toBe('resize');
  });
});
