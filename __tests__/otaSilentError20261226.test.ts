import * as fs from 'fs';
import * as path from 'path';

// Varun (26 Dec 2026): "Update check failed" kisi ke phone par
// nahi dikhna chahiye. Net band ho ya download fail ho, OTA
// chup chaap agli check par phir try karega — user ko error
// kabhi nahi. Ye test wahi pakka karta hai ki woh toast wala
// text app code me kahin wapas na aaye.
const root = path.join(__dirname, '..');

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('OTA error user ko kabhi nahi dikhta (26 Dec 2026)', () => {
  it('app code me "Update check failed" kahin nahi hai', () => {
    const files = [
      ...walk(path.join(root, 'app')),
      ...walk(path.join(root, 'src')),
      ...walk(path.join(root, 'components')),
      ...walk(path.join(root, 'lib')),
      ...walk(path.join(root, 'api')),
    ];
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(fs.readFileSync(file, 'utf8')).not.toContain(
        'Update check failed',
      );
    }
  });

  it('lib/ota.ts error par chup rehta hai, Toast/Alert nahi', () => {
    const ota = fs.readFileSync(path.join(root, 'lib/ota.ts'), 'utf8');
    expect(ota).toContain('checkForUpdateAsync');
    expect(ota).toContain('catch');
    expect(ota).not.toContain('Toast');
    expect(ota).not.toContain('Alert');
    expect(ota).not.toContain('showToast');
  });
});
