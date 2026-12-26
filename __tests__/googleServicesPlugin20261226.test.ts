import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('google-services har prebuild par pakka (26 Dec 2026)', () => {
  it('plugin app.json mein laga hai aur file sahi package ki hai', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.plugins).toContain('./plugins/withGoogleServices');
    expect(app.expo.android.googleServicesFile).toBe('./google-services.json');
    const services = JSON.parse(read('google-services.json'));
    expect(services.client[0].client_info.android_client_info.package_name)
      .toBe(app.expo.android.package);
  });

  it('plugin file copy aur dono gradle hisse pakke karta hai', () => {
    const plugin = read('plugins/withGoogleServices.js');
    expect(plugin).toContain("path.join(androidRoot, 'app', 'google-services.json')");
    expect(plugin).toContain('com.google.gms:google-services');
    expect(plugin).toContain("apply plugin: 'com.google.gms.google-services'");
  });

  it('token haalat Settings footer mein dikhti hai, token khud nahi', () => {
    const service = read('lib/notificationService.ts');
    expect(service).toContain('PUSH_STATUS_KEY');
    expect(service).toContain("recordPushStatus('Notifications on')");
    const footer = read('components/settings/AppVersionFooter.tsx');
    expect(footer).toContain('PUSH_STATUS_KEY');
    // Line kabhi gayab nahi: haalat save na hui ho to bhi
    // setup pending dikhe, warna OTA aaya ya nahi pata nahi chalta.
    expect(footer).toContain("useState('Notifications setup pending')");
    const ota = read('lib/ota.ts');
    expect(ota).toContain('fetched.isNew || result.isAvailable');
  });
});
