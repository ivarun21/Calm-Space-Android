import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');

describe('splash screen style', () => {
  it('uses pale lavender background with transparent logo', () => {
    const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
    // SDK 58 removed the legacy top-level splash field; the
    // expo-splash-screen plugin config below is the source of truth.
    expect(app.expo.splash).toBeUndefined();
    const plugin = app.expo.plugins.find(
      (p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen'
    );
    expect(plugin[1].backgroundColor).toBe('#F0E7FA');
    expect(plugin[1].image).toContain('logo-transparent');
  });

  it('in-app loading is the one common AppLoadingScreen', () => {
    const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
    const screen = fs.readFileSync(
      path.join(root, 'components/AppLoadingScreen.tsx'), 'utf8',
    );
    expect(layout).toContain('AppLoadingScreen');
    expect(layout).not.toContain('SplashLogo');
    expect(screen).toContain('Colors.backgroundGradient');
    expect(screen).toContain('ActivityIndicator');
  });

  it('app-open loading is one circle-only screen, no sign-in text', () => {
    // Varun (22 Dec 2026): pehle "Sign in, please wait" wali screen,
    // phir dobara loading aati thi. Ab splash, login loader, guard,
    // MFA check aur PIN check sab ek hi AppLoadingScreen dikhate
    // hain: wahi gradient, sirf circle, koi text nahi.
    const files = [
      'app/_layout.tsx',
      'src/features/auth/screens/LoginScreen.tsx',
      'components/RecoveryPinGate.tsx',
    ].map((file) => fs.readFileSync(path.join(root, file), 'utf8'));
    for (const source of files) {
      expect(source).not.toContain('>Sign in, please wait<');
      expect(source).toContain('AppLoadingScreen');
    }
  });
});
