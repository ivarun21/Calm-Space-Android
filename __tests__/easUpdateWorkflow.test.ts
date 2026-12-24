import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('self-host OTA update workflow', () => {
  it('ui-ux push par GitHub Pages par publish karta hai, Expo limit nahi', () => {
    const workflow = read('.github/workflows/self-host-ota.yml');
    expect(workflow).toContain('push:');
    expect(workflow).toContain('- ui-ux');
    expect(workflow).toContain('expo export --platform android');
    expect(workflow).toContain('scripts/build-ota-manifest.cjs');
    expect(workflow).toContain('actions/deploy-pages');
    expect(workflow).not.toContain('eas update');
  });

  it('app apne manifest server ko sunta hai, Expo cloud ko nahi', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.updates.enabled).toBe(true);
    expect(app.expo.updates.url).toBe(
      'https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest',
    );
    expect(app.expo.updates.url).not.toContain('u.expo.dev');
    expect(app.expo.runtimeVersion).toBe(app.expo.version);
  });
});
