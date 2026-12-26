import * as fs from 'fs';
import * as path from 'path';

// Varun (26 Dec 2026): Forgot ke baad naye password se login
// par Security PIN baar-baar poochh raha tha, kai baar daalne
// ke baad bhi. Logic pakka: PIN sirf Register ke baad set
// karne ke liye, ya Forgot ke baad ek baar. Jab tak dobara
// Forget na ho, PIN phir nahi aayega. Saath mein PIN box par
// tap karne par keyboard nahi khulta tha, woh bhi fix.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('PIN ek baar, keyboard pakka (26 Dec 2026)', () => {
  it('PIN verify ke baad recovery flag saaf hota hai', () => {
    const priv = read('lib/privateData.ts');
    // Bind pending wale raaste par bhi flag saaf.
    expect(priv).toContain('isPinBindPending');
    expect(priv).toContain('clearKeyRecoveryNeeded');
    const bind = priv.slice(priv.indexOf('bindRestoredKeyToPassword'));
    expect(bind).toContain('setKeyRecoveryNeeded(userId, false)');
  });

  it('naya Forgot purani PIN verification khatm karta hai', () => {
    const priv = read('lib/privateData.ts');
    const mark = priv.slice(
      priv.indexOf('markKeyRecoveryNeeded'),
      priv.indexOf('clearKeyRecoveryNeeded'),
    );
    expect(mark).toContain('pinBindPending');
    expect(mark).toContain('setKeyRecoveryNeeded(userId, true)');
  });

  it('unlock race mein PIN ho chuka ho to flag dobara nahi lagta', () => {
    const priv = read('lib/privateData.ts');
    expect(priv).toContain('restoredNow');
    expect(priv).toContain('savePasswordKeyWrap(userId, restoredNow, pair)');
  });

  it('gate verify ho chuke PIN par page dobara nahi dikhata', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('isPinBindPending(userId)');
    expect(gate).toContain('clearKeyRecoveryNeeded(userId)');
    // Register/new account par set screen waisa hi hai.
    expect(gate).toContain("setMode('set')");
  });

  it('PIN box tap par keyboard pakka khulta hai', () => {
    const boxes = read('components/PinBoxes.tsx');
    expect(boxes).toContain('openKeyboard');
    expect(boxes).toContain('blur()');
    expect(boxes).toContain('onPressIn={openKeyboard}');
    // Input boxon ke upar poora faila hai, 1x1 chhupa nahi.
    expect(boxes).not.toContain('height: 1, width: 1');
    expect(boxes).toContain("position: 'absolute', top: 0, left: 0, right: 0, bottom: 0");
  });
});
