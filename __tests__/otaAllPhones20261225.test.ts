import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Varun, 25 Dec 2026: OTA sab phone me jaye, toggle gate hata,
// Phone Updates system rehne do, toggle wala baad me theek hoga.
describe('OTA sab phone ke liye', () => {
  it('manifest function toggle/code check nahi karta', () => {
    const fn = read('supabase/functions/ota-manifest/index.ts');
    expect(fn).not.toContain('phone_update_allowed');
    expect(fn).not.toContain('calm-device-code');
    expect(fn).toContain('mode: "all"');
  });

  it('app toggle check nahi karta aur 0.9 second me check karta hai', () => {
    const app = read('lib/otaUpdate.ts');
    expect(app).not.toContain('phone_update_allowed');
    expect(app).not.toContain('updateAllowedForThisPhone');
    expect(app).toContain('}, 900);');
    expect(app).toContain('Updates.reloadAsync()');
  });

  it('Phone Updates system abhi bhi hai', () => {
    expect(
      fs.existsSync(path.join(root, 'components/admin/PhoneUpdates.tsx')),
    ).toBe(true);
  });
});
