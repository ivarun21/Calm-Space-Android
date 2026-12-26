import * as fs from 'fs';
import * as path from 'path';

const appJson = fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8');
const config = JSON.parse(appJson).expo;

describe('Expo OTA nahi, apna bridge proper', () => {
  it('update sirf apne server se, launch check chalu', () => {
    expect(config.updates.url).toContain('supabase.co/functions/v1/ota-manifest');
    expect(config.updates.checkAutomatically).toBe('ON_LOAD');
    expect(appJson).not.toContain('u.expo.dev');
    expect(config.extra?.eas).toBeUndefined();
    expect(config.owner).toBeUndefined();
  });
});
