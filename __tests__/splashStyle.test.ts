import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');

describe('splash screen style', () => {
  it('uses pale lavender background with transparent logo', () => {
    const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
    expect(app.expo.splash.backgroundColor).toBe('#F0E7FA');
    expect(app.expo.splash.image).toContain('logo-transparent');
    const plugin = app.expo.plugins.find(
      (p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen'
    );
    expect(plugin[1].backgroundColor).toBe('#F0E7FA');
    expect(plugin[1].image).toContain('logo-transparent');
  });

  it('in-app loading screen matches gradient and logo', () => {
    const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
    expect(layout).toContain('Colors.backgroundGradient');
    expect(layout).toContain('SplashLogo');
  });

  it('app-open loading is one circle-only screen, no sign-in text', () => {
    // Varun (22 Dec 2026): pehle "Sign in, please wait" wali screen,
    // phir dobara loading aati thi. Ab login loader, guard aur MFA
    // check teeno ek hi gradient par sirf circle dikhate hain.
    const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
    const login = fs.readFileSync(
      path.join(root, 'src/features/auth/screens/LoginScreen.tsx'), 'utf8',
    );
    expect(layout).not.toContain('>Sign in, please wait<');
    expect(login).not.toContain('>Sign in, please wait<');
    expect(login).toContain('Colors.backgroundGradient');
  });
});
