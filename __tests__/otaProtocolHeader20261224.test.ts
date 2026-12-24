import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Root cause (24 Dec 2026, phone par 2.0.6 phir bhi toast nahi):
// GitHub Pages static hai, expo-protocol-version response header de
// hi nahi sakta. expo-updates bina us header ke manifest ko legacy
// keh kar reject kar deta hai ("Legacy manifests are no longer
// supported"), check chup-chaap fail hota tha, toast kabhi aata hi
// nahi tha. Fix: manifest Supabase ota-manifest function se aata
// hai jo header deta hai; bundle/assets Pages par hi rehte hain.
describe('OTA protocol header root fix', () => {
  const app = JSON.parse(read('app.json'));

  it('APK manifest function se sunta hai, seedha Pages se nahi', () => {
    expect(app.expo.updates.enabled).toBe(true);
    expect(app.expo.updates.url).toBe(
      'https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest',
    );
    expect(app.expo.updates.url).not.toContain('github.io');
    expect(app.expo.updates.codeSigningCertificate).toBeUndefined();
    expect(app.expo.updates.codeSigningMetadata).toBeUndefined();
    // Update URL native build me jata hai, isliye runtime badha hai:
    // 2.0.6 APK Pages URL par bandha hai, use update kabhi nahi
    // milega; 2.0.7 ka ek naya build lagega, phir hand-to-hand.
    expect(app.expo.version).toBe('2.0.7');
    expect(app.expo.runtimeVersion).toBe('2.0.7');
    expect(app.expo.android.versionCode).toBe(27);
  });

  it('function har response par expo-protocol-version header deta hai', () => {
    const fn = read('supabase/functions/ota-manifest/index.ts');
    // 200 unsigned, 200 signed aur 204 no-update: teeno par header.
    const headerCount = fn.split('"expo-protocol-version": "1"').length - 1;
    expect(headerCount).toBeGreaterThanOrEqual(3);
    // Secret na ho to 503 kabhi nahi.
    expect(fn).not.toContain('status: 503');
    // Pages cache-bust: push ke baad naya manifest turant mile.
    expect(fn).toContain('?v=${Date.now()}');
  });

  it('plugin aur preflight wahi function URL lock karte hain', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { UPDATE_URL } = require('../plugins/withOtaBridge');
    expect(UPDATE_URL).toBe(app.expo.updates.url);
    const preflight = read('scripts/check-android-release.cjs');
    expect(preflight).toContain(app.expo.updates.url);
    expect(preflight).not.toContain(
      "expo?.updates?.url !== 'https://ivarun21.github.io",
    );
  });

  it('visible test change: CALM Support subtitle naya hai', () => {
    const screen = read('src/features/student/screens/StudentCalmScreen.tsx');
    expect(screen).toContain('CALM Support');
    expect(screen).toContain('Connect with health professionals, anytime');
  });
});
