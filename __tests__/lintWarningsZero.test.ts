import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// 23 Dec 2026: build ke time yellow warning nahi chahiye. Lint
// warnings asal code fix se zero hue; ye test rokta hai ki koi
// rule warn par gira kar ya eslint-disable laga kar warning
// chhupaye.
const root = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx|js)$/.test(name) ? [rel] : [];
  });
}

describe('lint warnings zero', () => {
  it('eslint config koi rule warn par nahi girata', () => {
    const config = readFileSync(join(root, 'eslint.config.js'), 'utf8');
    expect(config).not.toContain("'warn'");
    expect(config).not.toContain('"warn"');
  });

  it('app code mein eslint-disable nahi hai', () => {
    const offenders = ['app', 'components', 'lib', 'src', 'hooks', 'providers', 'api']
      .flatMap(sourceFiles)
      .filter((rel) => readFileSync(join(root, rel), 'utf8').includes('eslint-disable'));
    expect(offenders).toEqual([]);
  });
});
