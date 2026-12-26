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
  it('breathing shapes saaf hain: box overlap nahi, triangle square nahi, star kinaara', () => {
    const breathing = read('src/features/toolkit/screens/toolkit-breathing.tsx');
    // Box ke bade hone ki jagah pehle se rakhi hai, text par nahi chadhta.
    expect(breathing).toContain('width: 196, height: 196');
    // Triangle ke peeche square shadow nahi hai.
    const triangle = breathing.slice(breathing.indexOf('triangleShape: {'),
      breathing.indexOf('topLabel: {'));
    expect(triangle).not.toContain('elevation:');
    expect(triangle).not.toContain('shadowColor:');
    // Star ball wale points se bana hai, ball andar wale kono se bhi guzarti hai.
    expect(breathing).toContain('points="110,30 129,83 186,85');
    expect(breathing).toContain('{ x: 19, y: -27 }');
    expect(breathing).not.toContain('name="star" size={22}');
  });
  it('unused deps package.json mein nahi hain', () => {
    const pkg = JSON.parse(read('package.json'));
    // expo-updates ab on-air update ke liye jaan-boojh kar hai.
    expect(pkg.dependencies['expo-updates']).toBeDefined();
    expect(pkg.devDependencies['ts-jest']).toBeUndefined();
    expect(pkg.devDependencies['expo-module-scripts']).toBeUndefined();
  });
});
