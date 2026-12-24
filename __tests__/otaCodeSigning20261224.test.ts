import * as fs from 'fs';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { verifyAndroidRelease } = require('../scripts/check-android-release.cjs');

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Signed route (Supabase ota-manifest + certificate) secret na lagne
// se 503 de raha tha, phone tak update pahuncha hi nahi. Runtime
// 2.0.6 se manifest seedha GitHub Pages se aata hai: ui-ux push ->
// workflow publish -> phone download, koi secret nahi chahiye.
// Signing wapas lagana ho to pehle secret live lagao, phir
// certificate + naya runtime build.
describe('OTA bina-secret route (GitHub Pages manifest)', () => {
  const app = JSON.parse(read('app.json'));

  it('APK seedha Pages manifest sunta hai, aadha signing config nahi', () => {
    expect(app.expo.updates.enabled).toBe(true);
    expect(app.expo.updates.url).toBe(
      'https://ivarun21.github.io/Calm-Space-Android/manifest.json',
    );
    expect(app.expo.updates.codeSigningCertificate).toBeUndefined();
    expect(app.expo.updates.codeSigningMetadata).toBeUndefined();
    // Update URL native build me jata hai, isliye runtime badha hai:
    // purana 2.0.5 APK ye update nahi lega, naya build lagega.
    expect(app.expo.version).toBe('2.0.6');
    expect(app.expo.runtimeVersion).toBe('2.0.6');
    expect(app.expo.android.versionCode).toBe(26);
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
