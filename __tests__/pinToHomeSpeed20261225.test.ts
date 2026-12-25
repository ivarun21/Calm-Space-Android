import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 25 Dec 2026: Splash, Login, Forgot, Register aur
// Security PIN page sab dekho, PIN page se Home tak bahut
// time lag raha hai. Asli deri sahi PIN ke baad thi: gate
// login-unlock khatm hone ka intezaar karke hi Home kholta
// tha, aur key derivation har 500 iteration par bina shart
// rukta tha.
describe('Security PIN se Home tez (25 Dec 2026)', () => {
  it('sahi PIN par Home turant, bind peeche chalta hai', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    const restoreAt = gate.indexOf('const submitRestore');
    const restore = gate.slice(restoreAt, gate.indexOf('const submitSkipRestore'));
    // Nishan turant, Home turant, bind peeche (26 Dec 2026).
    expect(restore).toContain('markPinVerified(userId)');
    expect(restore).toContain('void bindRestoredKeyToPassword(userId)');
    // Unlock ka intezaar Home ko nahi rokta.
    expect(restore).toContain(
      'void bindRestoredKeyToPasswordWhenReady(userId)');
    expect(restore).not.toContain(
      'await bindRestoredKeyToPasswordWhenReady(userId)');
    expect(restore.indexOf("setMode('clear')"))
      .toBeLessThan(restore.indexOf('void bindRestoredKeyToPasswordWhenReady'));
  });

  it('key derivation sirf frame bhar kaam hone par rukta hai', () => {
    const data = read('lib/privateData.ts');
    expect(data).toContain('Date.now() - lastYieldAt >= (priority ? 50 : 12)');
    expect(data).not.toContain('const CHUNK = 500;');
    // Restored key save aur flag hatana saath-saath.
    expect(data).toContain('await Promise.all([\n    storeKeyPair(userId, pair),');
  });

  it('splash security check par hamesha nahi rukta, gate waisa hi hai', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('setTimeout(() => resolve(true), 900)');
    expect(layout).toContain('if (!passed) setIsSecurityCheckPassed(false);');
    expect(layout).toContain('Security Violation');
  });
});
