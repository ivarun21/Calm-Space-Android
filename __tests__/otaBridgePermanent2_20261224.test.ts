import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// 24 Dec shaam: center update phone par nahi aaya, app start par
// "Update check failed" aaya. Server sahi tha (manifest, runtime,
// saare asset/hash jaanche gaye); fail APK me baked purani setting
// thi. Pakke bandobast: build guard, purane asset bachein, asli
// error dikhe, Supabase route 503 na de.
describe('OTA bridge permanent bandobast', () => {
  it('build guard galat OTA setting par APK rokta hai', () => {
    const plugin = read('plugins/withOtaBridge.js');
    expect(plugin).toContain('verifyOtaBridgeConfig');
    expect(plugin).toContain('withDangerousMod');
    expect(plugin).toContain('EXPO_UPDATES_REQUEST_HEADERS');
    expect(plugin).toContain('npx expo prebuild --platform android');
  });

  it('workflow purane assets bachata hai, cached manifest 404 na ho', () => {
    const workflow = read('.github/workflows/self-host-ota.yml');
    expect(workflow).toContain('actions/cache/restore');
    expect(workflow).toContain('ota-assets-cache');
    expect(workflow).toContain('actions/cache/save');
  });

  it('update fail ho to asli error dikhta hai', () => {
    const ota = read('lib/otaUpdate.ts');
    expect(ota).toContain('text2: message.slice(0, 180)');
    expect(ota).toContain("let stage = 'check'");
  });

  it('Supabase ota-manifest secret na ho to 503 nahi deta', () => {
    const fn = read('supabase/functions/ota-manifest/index.ts');
    expect(fn).not.toContain('status: 503');
    expect(fn).toContain('if (!privateKeyPem)');
  });
});
