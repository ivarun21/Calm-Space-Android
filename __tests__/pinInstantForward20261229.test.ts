import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: Security PIN daalte hi haatho-haath aage
// screen, database key sync background mein, wait nahi.
describe('PIN daalte hi aage, sync background (29 Dec 2026)', () => {
  it('restore PIN par turant clear, verify/bind peeche', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    const restore = gate.slice(
      gate.indexOf('const submitRestore'),
      gate.indexOf('const submitSkipRestore'),
    );
    expect(restore.indexOf("setMode('clear')"))
      .toBeLessThan(restore.indexOf('restoreKeyPairWithPin(userId, email, enteredPin)'));
    expect(restore).toContain('void bindRestoredKeyToPassword(userId)');
    expect(restore).not.toContain('await bindRestoredKeyToPassword(userId)');
    // Galat PIN par page error ke saath wapas.
    expect(restore).toContain("setMode('restore')");
    expect(restore).toContain('That PIN did not open your saved data');
  });

  it('set PIN par turant clear, save background', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    const set = gate.slice(
      gate.indexOf('const submitSet'),
      gate.indexOf('const submitRestore'),
    );
    expect(set).toContain('saveRecoveryPinInBackground(userId, email, enteredPin)');
    expect(set).toContain("setMode('clear')");
  });
});
