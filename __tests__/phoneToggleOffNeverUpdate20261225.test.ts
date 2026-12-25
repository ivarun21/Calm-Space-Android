import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) =>
  readFileSync(join(__dirname, '..', path), 'utf8');

// Varun, 25 Dec 2026 shaam: toggle system pareshan kar raha tha,
// isliye ab OTA sab phone me jayega. Toggle system save rehta
// hai, baad me isi ko implement karke update karenge. Abhi woh
// update rokta nahi hai.
describe('OTA sab phone me, toggle system save', () => {
  it('app update rokne wala toggle check nahi karta', () => {
    const ota = read('lib/otaUpdate.ts');
    expect(ota).not.toContain('updateAllowedForThisPhone');
    expect(ota).not.toContain('phone_update_allowed');
    expect(ota).toContain('Updates.checkForUpdateAsync()');
    expect(ota).toContain('Updates.reloadAsync()');
    // User ko raw error toast kabhi nahi.
    expect(ota).not.toContain("text1: 'Update check failed'");
  });

  it('launch par native check chalu hai taaki update pakka pahunche', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.updates.checkAutomatically).toBe('ON_LOAD');
    const plugin = read('plugins/withOtaBridge.js');
    expect(plugin).toContain(
      "'expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH': 'ALWAYS'",
    );
  });

  it('manifest function sabko manifest deta hai, fail chup nahi rehta', () => {
    const fn = read('supabase/functions/ota-manifest/index.ts');
    expect(fn).toContain('mode: "all"');
    expect(fn).not.toContain('phone_update_allowed');
    expect(fn).not.toContain('calm-device-code');
    // Upstream fail ho to wajah dikhe, chup-chaap 204 na jaye.
    expect(fn).toContain('x-calm-ota');
    expect(fn).toContain('"debug"');
    expect(fn).toContain('lastGoodManifest');
  });

  it('toggle wala SQL save hai, baad me implement hoga', () => {
    const sql = read(
      'supabase/migrations/20261225_phone_toggle_off_never_update.sql',
    );
    expect(sql).toContain('create or replace function public.phone_update_allowed');
    expect(sql).toContain('return coalesce(v_enabled, false);');
    // Dobara chalane par kisi ka toggle nahi badalna chahiye.
    expect(sql).not.toContain('set updates_enabled = true');
  });
});
