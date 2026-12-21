import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('optimize + connections', () => {
  it('index entry expo-router se juda hai, tuta ./App nahi', () => {
    expect(read('index.js')).toContain("expo-router/entry");
    expect(read('index.js')).not.toContain('./App');
  });
  it('Play Integrity startup se fail-open juda hai', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('verifyPlayIntegrityOnServer');
    expect(layout).toContain('.catch(() => null)');
  });
  it('Breathing mein bundled Calm Lofi default soundtrack hai', () => {
    const breathing = read('src/features/toolkit/screens/toolkit-breathing.tsx');
    expect(breathing).toContain('assets/sounds/lofi.mp3');
    expect(breathing).toContain('Calm Lofi');
  });
  it('unused deps package.json mein nahi hain', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.dependencies['expo-updates']).toBeUndefined();
    expect(pkg.devDependencies['ts-jest']).toBeUndefined();
    expect(pkg.devDependencies['expo-module-scripts']).toBeUndefined();
  });
});
