import * as fs from 'fs';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { verifyAndroidRelease } = require('../scripts/check-android-release.cjs');

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('OTA code signing (signed self-host manifest)', () => {
  const app = JSON.parse(read('app.json'));

  it('APK me certificate embed hai aur signed manifest URL hai', () => {
    expect(app.expo.updates.url).toBe(
      'https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest',
    );
    expect(app.expo.updates.codeSigningCertificate).toBe('./certs/certificate.pem');
    expect(app.expo.updates.codeSigningMetadata).toEqual({
      keyid: 'main',
      alg: 'rsa-v1_5-sha256',
    });
    expect(read('certs/certificate.pem')).toContain('BEGIN CERTIFICATE');
    // Certificate native build me jata hai, isliye runtime badha hai.
    expect(app.expo.runtimeVersion).toBe('2.0.5');
    expect(app.expo.android.versionCode).toBe(25);
  });

  it('private key repo me nahi hai: gitignore + koi key material nahi', () => {
    const gitignore = read('.gitignore');
    expect(gitignore).toContain('keys/');
    expect(gitignore).toContain('!certs/certificate.pem');
    for (const file of [
      'app.json',
      'supabase/functions/ota-manifest/index.ts',
      'certs/certificate.pem',
    ]) {
      expect(read(file)).not.toContain('PRIVATE KEY');
    }
  });

  it('Edge Function secret se sign karke multipart manifest deta hai', () => {
    const fn = read('supabase/functions/ota-manifest/index.ts');
    expect(fn).toContain('OTA_SIGNING_PRIVATE_KEY');
    expect(fn).toContain('expo-signature');
    expect(fn).toContain('multipart/mixed');
    expect(fn).toContain('RSASSA-PKCS1-v1_5');
    expect(fn).toContain('https://ivarun21.github.io/Calm-Space-Android/manifest.json');
  });

  it('preflight unsigned config wala build rokta hai', () => {
    const pkg = JSON.parse(read('package.json'));
    const unsigned = JSON.parse(JSON.stringify(app));
    delete unsigned.expo.updates.codeSigningCertificate;
    unsigned.expo.updates.url =
      'https://ivarun21.github.io/Calm-Space-Android/manifest.json';
    const { errors } = verifyAndroidRelease({ app: unsigned, pkg });
    expect(errors.join(' ')).toMatch(/code signing|Signed OTA/);
  });
});
