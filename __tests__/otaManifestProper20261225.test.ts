import * as fs from 'fs';
import * as path from 'path';

const fn = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'functions', 'ota-manifest', 'index.ts'),
  'utf8',
);

describe('ota-manifest proper (25 Dec 2026)', () => {
  it('health check deta hai', () => {
    expect(fn).toContain('health');
    expect(fn).toContain('ota-manifest');
  });
  it('signature kabhi nahi lagata, APK me certificate nahi hai', () => {
    expect(fn).not.toContain('OTA_SIGNING_PRIVATE_KEY');
    expect(fn).not.toContain('expo-signature');
  });
  it('toggle ON ko manifest, OFF ya bina code ko 204', () => {
    expect(fn).toContain('phone_update_allowed');
    expect(fn).toContain('status: 204');
    expect(fn).toContain('calm-device-code');
  });
  it('dashboard editor se deploy par na bigde: template literal nahi', () => {
    expect(fn).not.toContain('`');
  });
});
