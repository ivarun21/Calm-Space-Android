import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) =>
  readFileSync(join(__dirname, '..', path), 'utf8');

// Varun, 25 Dec 2026: toggle OFF tha phir bhi phone me update
// aa gaya. Pakka fix: OFF par update kabhi na aaye.
describe('toggle OFF par update kabhi nahi', () => {
  it('app me server se pakka haan na mile to update nahi milta', () => {
    const ota = read('lib/otaUpdate.ts');
    expect(ota).toContain("return !error && data === true;");
    expect(ota).not.toContain('update mat roko');
    // Download se theek pehle dobara poochhna zaroori hai.
    const checks = ota.match(/updateAllowedForThisPhone\(updateId\)/g) ?? [];
    expect(checks.length).toBeGreaterThanOrEqual(2);
    // Phone ka code update server ko bhi jata hai, taaki native
    // launch check bhi toggle se bandha rahe.
    expect(ota).toContain("setExtraParamAsync('calm-device-code'");
  });

  it('launch par native check band hai, woh toggle bypass karta tha', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.updates.checkAutomatically).toBe('NEVER');
    const plugin = read('plugins/withOtaBridge.js');
    expect(plugin).toContain(
      "'expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH': 'NEVER'",
    );
  });

  it('manifest function OFF wale phone ko manifest hi nahi deta', () => {
    const fn = read('supabase/functions/ota-manifest/index.ts');
    expect(fn).toContain('phone_update_allowed');
    expect(fn).toContain('calm-device-code');
    expect(fn).toContain(
      'if (phoneCode && !(await updateAllowedForPhone(phoneCode, parsed.id)))',
    );
    // Server se pakka jawab na mile to bhi naa.
    expect(fn).toContain('if (!res.ok) return false');
  });

  it('SQL me unknown ya OFF phone ka jawab naa hai', () => {
    const sql = read(
      'supabase/migrations/20261225_phone_toggle_off_never_update.sql',
    );
    expect(sql).toContain('create or replace function public.phone_update_allowed');
    expect(sql).toContain('return coalesce(v_enabled, false);');
    // Dobara chalane par kisi ka toggle nahi badalna chahiye.
    expect(sql).not.toContain('set updates_enabled = true');
  });
});
