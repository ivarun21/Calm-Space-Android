import * as fs from 'fs';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { verifyAndroidRelease } = require('../scripts/check-android-release.cjs');

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Manifest Supabase ota-manifest function se aata hai (bundle/assets
// GitHub Pages par): Pages static hai, expo-protocol-version header
// de nahi sakta, aur expo-updates bina header ke manifest reject
// kar deta hai. Function secret ho to sign karta hai, na ho to bina
// signature deta hai — koi secret zaroori nahi. Signing certificate
// APK me lagana ho to pehle secret live lagao, phir certificate +
// naya runtime build.
describe('OTA bina-secret route (ota-manifest function)', () => {
  const app = JSON.parse(read('app.json'));

  it('APK manifest function sunta hai, aadha signing config nahi', () => {
    expect(app.expo.updates.enabled).toBe(true);
    expect(app.expo.updates.url).toBe(
      'https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest',
    );
    expect(app.expo.updates.codeSigningCertificate).toBeUndefined();
    expect(app.expo.updates.codeSigningMetadata).toBeUndefined();
    // Update URL native build me jata hai, isliye runtime badha hai:
    // purana 2.0.6 APK ye update nahi lega, naya build lagega.
    expect(app.expo.version).toBe('2.0.3');
    expect(app.expo.runtimeVersion).toBe('2.0.7');
    expect(app.expo.android.versionCode).toBe(23);
  });

  it('certificate/private key repo me surakshit hai, key material nahi', () => {
    const gitignore = read('.gitignore');
    expect(gitignore).toContain('keys/');
    expect(read('certs/certificate.pem')).toContain('BEGIN CERTIFICATE');
    for (const file of ['app.json', 'certs/certificate.pem']) {
      expect(read(file)).not.toContain('PRIVATE KEY');
    }
  });

  it('preflight aadha signing config wala build rokta hai', () => {
    const pkg = JSON.parse(read('package.json'));
    const half = JSON.parse(JSON.stringify(app));
    half.expo.updates.codeSigningCertificate = './certs/certificate.pem';
    const { errors } = verifyAndroidRelease({ app: half, pkg });
    expect(errors.join(' ')).toMatch(/code signing/);
  });

  it('preflight sahi bina-secret config pass karta hai', () => {
    const pkg = JSON.parse(read('package.json'));
    const { errors } = verifyAndroidRelease({ app, pkg });
    expect(errors.join(' ')).not.toMatch(/OTA|code signing/);
  });
});
