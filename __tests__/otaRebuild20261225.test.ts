import * as fs from 'fs';
import * as path from 'path';

// Varun (25 Dec 2026): OTA poora hata kar dobara banaya, Phone
// Updates tab aur uski files sab uda di. Ab ek hi raasta hai:
// ui-ux push -> GitHub Pages bundle -> ota-manifest function ->
// har phone update. Koi toggle/select nahi.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const has = (rel: string) => fs.existsSync(path.join(root, rel));

describe('OTA rebuild, Phone Updates gaya (25 Dec 2026)', () => {
  it('purani OTA aur Phone Updates files maujood nahi hain', () => {
    for (const file of [
      'lib/otaUpdate.ts',
      'lib/phoneDevice.ts',
      'components/admin/PhoneUpdates.tsx',
      'plugins/withOtaBridge.js',
      'scripts/build-ota-manifest.cjs',
      '.github/workflows/self-host-ota.yml',
      'docs/ota-bridge-setup.md',
      'supabase/migrations/20261225_phone_devices.sql',
      'supabase/migrations/20261225_phone_all_in_one_fix.sql',
    ]) {
      expect(has(file)).toBe(false);
    }
  });

  it('nayi OTA files hain aur app unhi se juda hai', () => {
    for (const file of [
      'lib/ota.ts',
      'plugins/withOta.js',
      'scripts/ota-manifest.cjs',
      '.github/workflows/ota.yml',
      'docs/ota.md',
      'supabase/functions/ota-manifest/index.ts',
      'supabase/migrations/20261225_phone_updates_remove.sql',
    ]) {
      expect(has(file)).toBe(true);
    }
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("from '@/lib/ota'");
    expect(layout).toContain('startOtaUpdates()');
    expect(layout).not.toContain('otaUpdate');
  });

  it('app.json: wahi URL, runtime wahi, plugin naya, native check band', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.updates.enabled).toBe(true);
    expect(app.expo.updates.url).toBe(
      'https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest',
    );
    expect(app.expo.updates.checkAutomatically).toBe('NEVER');
    expect(app.expo.runtimeVersion).toBe('2.0.7');
    expect(app.expo.plugins).toContain('./plugins/withOta');
    expect(app.expo.plugins).not.toContain('./plugins/withOtaBridge');
    expect(app.expo.updates.codeSigningCertificate).toBeUndefined();
  });

  it('phone taraf: har 5 second check, download karke turant apply, error chup', () => {
    const ota = read('lib/ota.ts');
    expect(ota).toContain('CHECK_EVERY_MS = 5_000');
    expect(ota).toContain('checkForUpdateAsync');
    expect(ota).toContain('fetchUpdateAsync');
    expect(ota).toContain('reloadAsync');
    expect(ota).not.toContain('Toast');
    expect(ota).not.toContain('phoneDevice');
  });

  it('function: sabko manifest, koi toggle/phone code nahi, header pakka', () => {
    const fn = read('supabase/functions/ota-manifest/index.ts');
    expect(fn).toContain('expo-protocol-version');
    expect(fn).toContain('v: 3');
    expect(fn).toContain('ivarun21.github.io/Calm-Space-Android/manifest.json');
    expect(fn).not.toContain('phone_devices');
    expect(fn).not.toContain('device_code');
    expect(fn).not.toContain('updates_enabled');
    expect(fn).not.toContain('`');
  });

  it('workflow: ui-ux push par Pages publish', () => {
    const wf = read('.github/workflows/ota.yml');
    expect(wf).toContain('branches: [ui-ux]');
    expect(wf).toContain('scripts/ota-manifest.cjs');
    expect(wf).toContain('deploy-pages');
  });

  it('plugin purani setting saaf karke sahi likhta hai', () => {
    const { applyOta, UPDATE_URL } = require('../plugins/withOta');
    const manifest = {
      manifest: {
        application: [{
          'meta-data': [
            { $: { 'android:name': 'expo.modules.updates.CODE_SIGNING_CERTIFICATE', 'android:value': 'purana' } },
            { $: { 'android:name': 'expo.modules.updates.EXPO_UPDATE_URL', 'android:value': 'https://purana.example' } },
            { $: { 'android:name': 'koi.aur.meta', 'android:value': 'rahe' } },
          ],
        }],
      },
    };
    const out = applyOta(manifest, '2.0.7');
    const meta = out.manifest.application[0]['meta-data'];
    const byName = Object.fromEntries(
      meta.map((e: any) => [e.$['android:name'], e.$['android:value']]),
    );
    expect(byName['expo.modules.updates.EXPO_UPDATE_URL']).toBe(UPDATE_URL);
    expect(byName['expo.modules.updates.EXPO_RUNTIME_VERSION']).toBe('2.0.7');
    expect(byName['expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH']).toBe('NEVER');
    expect(byName['expo.modules.updates.CODE_SIGNING_CERTIFICATE']).toBeUndefined();
    expect(byName['koi.aur.meta']).toBe('rahe');
  });

  it('manifest builder commit se stable id banata hai', () => {
    const { updateIdFor } = require('../scripts/ota-manifest.cjs');
    const a = updateIdFor('abc123', '2.0.7', 'bundlekey');
    expect(a).toBe(updateIdFor('abc123', '2.0.7', 'bundlekey'));
    expect(a).not.toBe(updateIdFor('def456', '2.0.7', 'bundlekey'));
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('Admin/app me Phone Updates ka koi nishan nahi bacha', () => {
    for (const file of [
      'src/features/admin/screens/AdminHomeScreen.tsx',
      'lib/appUsage.ts',
      'lib/sessionLogout.ts',
    ]) {
      const text = read(file);
      expect(text).not.toContain('PhoneUpdates');
      expect(text).not.toContain('phoneDevice');
      expect(text).not.toContain('Phone Updates');
    }
    const sql = read('supabase/migrations/20261225_phone_updates_remove.sql');
    expect(sql).toContain('drop table if exists public.phone_devices');
  });
});
