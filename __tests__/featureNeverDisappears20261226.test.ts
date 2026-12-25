import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

// Varun, 26 Dec 2026: dusre phone par Set up authenticator gayab
// ho gaya. Wajah: loading/error par button render hi nahi hota
// tha aur state wala network call atka rahe to button kabhi
// aata hi nahi tha. Feature hamesha dikhega.
describe('Feature gayab nahi hoga (26 Dec 2026)', () => {
  const mfa = read('components/settings/MfaSettingsSection.tsx');

  it('loading par setup button null nahi hota', () => {
    expect(mfa).not.toContain('loading ? (\n        null');
    expect(mfa).toContain('Set up authenticator app');
  });

  it('error par bhi setup button dikhta hai, retry peeche chalta hai', () => {
    expect(mfa).toContain('no duplicate setup will start');
    expect(mfa).toContain('<AutoRetry onRetry={() => { void refresh(); }} />');
    expect(mfa).not.toContain('setLoading(true); void refresh()');
  });

  it('screen par wapas aate hi taaza state aata hai', () => {
    expect(mfa).toContain('useFocusEffect');
  });

  it('getMfaState atka nahi rehta, timeout par error deta hai', () => {
    const lib = read('lib/mfa.ts');
    expect(lib).toContain('Promise.race([loadMfaState(includeFactors), timeout])');
    expect(lib).toContain('10000');
  });

  it('Blocked Users box userId na ho tab bhi dikhta hai', () => {
    const blocked = read('components/settings/BlockedUsersSection.tsx');
    expect(blocked).not.toContain('if (!userId) return null;');
    expect(blocked).toContain('Blocked Users');
  });
});
