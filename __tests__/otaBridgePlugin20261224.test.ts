import * as fs from 'fs';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyOtaBridge, UPDATE_URL } = require('../plugins/withOtaBridge');

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Purana android/ folder PC par pada rehta hai aur prebuild bina
// --clean ke purani OTA meta-data (signed route ka certificate,
// purana Supabase URL, purana runtime) saaf nahi karta tha. Wahi
// chup-chaap fail tha: APK unsigned Pages manifest reject karta
// raha aur update phone par kabhi nahi aaya.
describe('OTA bridge prebuild plugin', () => {
  const staleManifest = () => ({
    manifest: {
      application: [
        {
          'meta-data': [
            {
              $: {
                'android:name':
                  'expo.modules.updates.CODE_SIGNING_CERTIFICATE',
                'android:value': 'purana-certificate',
              },
            },
            {
              $: {
                'android:name': 'expo.modules.updates.CODE_SIGNING_METADATA',
                'android:value': 'purana-metadata',
              },
            },
            {
              $: {
                'android:name': 'expo.modules.updates.EXPO_UPDATE_URL',
                'android:value': 'https://purana-supabase.example/manifest',
              },
            },
            {
              $: {
                'android:name': 'expo.modules.updates.EXPO_RUNTIME_VERSION',
                'android:value': '2.0.5',
              },
            },
            {
              $: {
                'android:name': 'koi.aur.meta-data',
                'android:value': 'rehna-chahiye',
              },
            },
          ],
        },
      ],
    },
  });

  it('stale signing config aur purana URL/runtime hata kar sahi values likhta hai', () => {
    const result = applyOtaBridge(staleManifest(), '2.0.6');
    const entries = result.manifest.application[0]['meta-data'];
    const byName = Object.fromEntries(
      entries.map((e: any) => [e.$['android:name'], e.$['android:value']]),
    );
    expect(
      byName['expo.modules.updates.CODE_SIGNING_CERTIFICATE'],
    ).toBeUndefined();
    expect(
      byName['expo.modules.updates.CODE_SIGNING_METADATA'],
    ).toBeUndefined();
    expect(byName['expo.modules.updates.EXPO_UPDATE_URL']).toBe(UPDATE_URL);
    expect(byName['expo.modules.updates.EXPO_RUNTIME_VERSION']).toBe('2.0.6');
    expect(byName['expo.modules.updates.ENABLED']).toBe('true');
    expect(byName['expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH']).toBe(
      'ALWAYS',
    );
    expect(byName['koi.aur.meta-data']).toBe('rehna-chahiye');
    // Koi duplicate meta-data nahi.
    const names = entries.map((e: any) => e.$['android:name']);
    expect(new Set(names).size).toBe(names.length);
  });

  it('app.json me plugin registered hai aur URL/runtime manifest se match karta hai', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.plugins).toContain('./plugins/withOtaBridge');
    expect(app.expo.updates.url).toBe(UPDATE_URL);
    expect(app.expo.updates.codeSigningCertificate).toBeUndefined();
  });
});
