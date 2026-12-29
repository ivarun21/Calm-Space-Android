import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 26 Dec 2026: Admin dusre phone par login karne par
// Enter Your Security PIN baar baar aata tha, aur PIN bharne
// ke baad kai der tak Home nahi khulta tha.
describe('PIN ek baar, Home turant (26 Dec 2026)', () => {
  it('sahi PIN par nishan aur Home turant, bind peeche', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    const restore = gate.slice(
      gate.indexOf('const submitRestore'),
      gate.indexOf('const submitSkipRestore'),
    );
    expect(restore.indexOf("setMode('clear')"))
      .toBeLessThan(restore.indexOf('restoreKeyPairWithPin(userId, email, enteredPin)'));
    expect(restore.indexOf("setMode('clear')"))
      .toBeLessThan(restore.indexOf('void bindRestoredKeyToPassword(userId)'));
    expect(restore).not.toContain('await bindRestoredKeyToPassword(userId)');
    // Unlock khatm hone par PIN page wapas nahi aayega.
    expect(gate).toContain('isPinVerified(userId)');
  });

  it('naya Forgot purana nishan hatata hai, PIN ek baar phir aayega', () => {
    const data = read('lib/privateData.ts');
    const mark = data.slice(
      data.indexOf('markKeyRecoveryNeeded'),
      data.indexOf('clearKeyRecoveryNeeded'),
    );
    expect(mark).toContain('pinVerifiedUsers.delete(userId)');
  });

  it('logout se pehle band copy save, agle login par PIN nahi', () => {
    const data = read('lib/privateData.ts');
    const clear = data.slice(data.indexOf('clearPrivateDataKeys'));
    expect(clear.indexOf('savePasswordKeyWrap(userId, own, pending)'))
      .toBeLessThan(clear.indexOf('unlockGeneration.set'));
    // Band copy database mein jaati hai, dusra phone wahi
    // password se khol leta hai.
    expect(data).toContain("supabase.rpc('set_password_key_wrap'");
    expect(data).toContain("supabase.rpc('get_password_key_wrap')");
  });

  it('PIN derivation ko login derivation se pehle raasta', () => {
    const data = read('lib/privateData.ts');
    expect(data).toContain('priorityDerivations');
    expect(read('lib/recoveryPin.ts')).toContain('{ priority: true }');
  });
});
