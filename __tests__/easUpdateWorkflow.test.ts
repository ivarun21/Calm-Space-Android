import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('EAS OTA update workflow', () => {
  it('manual trigger par production channel update publish karta hai', () => {
    const workflow = read('.eas/workflows/update.yml');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('type: update');
    expect(workflow).toContain('channel: production');
    expect(workflow).not.toContain('push:');
  });

  it('app production channel par updates sunta hai', () => {
    const app = JSON.parse(read('app.json'));
    expect(app.expo.updates.enabled).toBe(true);
    expect(app.expo.updates.requestHeaders['expo-channel-name']).toBe('production');
  });
});
