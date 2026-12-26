import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('Play Integrity', () => {
  it('client token server ko bhejta hai, fail-open hai', () => {
    const client = read('lib/playIntegrity.ts');
    expect(client).toContain('verifyPlayIntegrityOnServer');
    expect(client).toContain("supabase.functions.invoke(\n      'verify-integrity'");
    expect(client).toContain('requestHash');
    // Project number na ho ya login na ho to chup-chaap null.
    expect(client).toContain('if (!playIntegrityCloudProjectNumber()) return null;');
    expect(client).toContain('if (!userId) return null;');
  });

  it('din mein ek user ki ek hi jaanch hoti hai', () => {
    const client = read('lib/playIntegrity.ts');
    expect(client).toContain('playIntegrityCheckedStorageKey');
    expect(client).toContain('playIntegrityDayKey');
    expect(client).toContain('if (lastCheckedDay === today)');
    // Marker server ko bhejne se pehle lagta hai.
    expect(client.indexOf('AsyncStorage.setItem(storageKey, today)')).toBeLessThan(
      client.indexOf("supabase.functions.invoke(\n      'verify-integrity'"),
    );
  });

  it('server Google se decode karke verdict jaanchta hai, jhootha pass nahi', () => {
    const server = read('supabase/functions/verify-integrity/index.ts');
    expect(server).toContain('decodeIntegrityToken');
    expect(server).toContain('https://www.googleapis.com/auth/playintegrity');
    expect(server).toContain('GOOGLE_PLAY_INTEGRITY_SERVICE_ACCOUNT');
    expect(server).toContain("error: 'not_configured' }, 501");
    expect(server).toContain('details.requestHash !== requestHash');
    expect(server).toContain("appVerdict === 'PLAY_RECOGNIZED'");
    expect(server).toContain("deviceVerdict.includes('MEETS_DEVICE_INTEGRITY')");
    // Bina login wala caller verdict nahi le sakta.
    expect(server).toContain("error: 'unauthorized' }, 401");
  });

  it('setup guide mein exact kram hai', () => {
    const guide = read('docs/play-integrity-setup.md');
    expect(guide).toContain('playIntegrityCloudProjectNumber');
    expect(guide).toContain('GOOGLE_PLAY_INTEGRITY_SERVICE_ACCOUNT');
    expect(guide).toContain('Protected with Play');
  });
});
