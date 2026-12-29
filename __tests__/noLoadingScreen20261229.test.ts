import * as fs from 'fs';
import * as path from 'path';

// Varun, 29 Dec 2026: complete app mein loading screen/spinner/
// skeleton kahin nahi, loading files delete, version OTA se nahi badhta.
const root = path.join(__dirname, '..');
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : walk(full);
    return /\.(tsx?|jsx?)$/.test(e.name) ? [full] : [];
  });
}
describe('no loading screen anywhere', () => {
  it('loading files delete ho gayi hain', () => {
    expect(fs.existsSync(path.join(root, 'components/AppLoadingScreen.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'components/chat/ChatLoadingSkeleton.tsx'))).toBe(false);
  });
  it('koi spinner/loading screen code mein nahi hai', () => {
    const bad = walk(root)
      .filter((f) => !f.includes('__tests__'))
      .filter((f) => /ActivityIndicator|AppLoadingScreen|ChatLoading/.test(fs.readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
  it('version sirf native build se padhta hai', () => {
    const src = fs.readFileSync(path.join(root, 'lib/appUpdate.ts'), 'utf8');
    expect(src).toContain('Application.nativeBuildVersion');
    expect(src).not.toContain('expoConfig');
    expect(src).not.toContain('FIREBASE_VERSION');
  });
});
