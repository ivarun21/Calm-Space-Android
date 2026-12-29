import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// Varun, 29 Dec 2026: Security PIN sirf register ke baad,
// password change ke baad (nayi key database mein set ho), ya
// login key database wali key se alag ho tab. Same key se login
// par PIN kabhi nahi.
describe('PIN only when key differs', () => {
  const gate = read('components/RecoveryPinGate.tsx');
  const priv = read('lib/privateData.ts');

  it('gate band ho jata hai jab unlock se key database wali key se mil jaye', () => {
    expect(gate).toContain("modeRef.current === 'restore'");
    expect(gate).toContain('ownKeyMatchesPublished(userId)');
    expect(gate).toContain("setMode('clear')");
  });

  it('PIN verify ho chuka ho to nayi password band copy database mein set hoti hai', () => {
    expect(priv).toContain('!recoveryNeeded');
    expect(priv).toContain('savePasswordKeyWrap(userId, stored, pair)');
    expect(priv).toContain("supabase.rpc('set_password_key_wrap'");
  });

  it('password change par PIN ek baar ke liye flag lagta hai', () => {
    const reencrypt = priv.slice(priv.indexOf('reencryptPrivateDataForNewPassword'));
    expect(reencrypt).toContain('await markKeyRecoveryNeeded(userId)');
  });

  it('register par PIN set screen rehta hai', () => {
    expect(gate).toContain("setMode('set')");
    expect(gate).toContain('hasRecoveryPin()');
  });
});
