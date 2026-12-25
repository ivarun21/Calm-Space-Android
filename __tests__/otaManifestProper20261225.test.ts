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
  it('sab phone ko manifest, toggle check nahi (Varun 25 Dec)', () => {
    expect(fn).not.toContain('phone_update_allowed');
    expect(fn).not.toContain('calm-device-code');
    expect(fn).toContain('mode: "all"');
    expect(fn).toContain('status: 204');
  });
  it('dashboard editor se deploy par na bigde: template literal nahi', () => {
    expect(fn).not.toContain('`');
  });
});
