import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Varun (25 Dec 2026): Security PIN daal diya phir bhi baar-baar
// maang raha tha aur connection wala error aata tha. PIN phone
// par rakha rahe, save na ho to bhi page wapas na aaye, internet
// aate hi database mein apne aap save ho jaye.
describe('PIN local save, page dobara nahi', () => {
  it('pending PIN phone ke secure hisse mein rakha jata hai', () => {
    const pin = read('lib/recoveryPin.ts');
    expect(pin).toContain("import * as SecureStore from 'expo-secure-store'");
    expect(pin).toContain('calm.pinPendingSave.${userId}');
    expect(pin).toContain('resumePendingRecoveryPinSave');
    expect(pin).toContain('hasPendingRecoveryPinSave');
    // Fail par rukna nahi: peeche try chalta rehta hai, rukawat
    // badhti hai par 60 second se zyada nahi.
    expect(pin).toContain('Math.min(waitMs * 2, 60_000)');
    expect(pin).not.toContain('pinSaveFailListeners');
    expect(pin).not.toContain('attempt < 5');
  });

  it('gate pending PIN par clear ho jata hai, fail par page nahi laata', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('await resumePendingRecoveryPinSave(userId)');
    expect(gate).not.toContain('onRecoveryPinSaveFailed');
    expect(gate).not.toContain('Your PIN could not be saved');
  });

  it('logout par phone wali pending PIN copy hat jati hai', () => {
    const priv = read('lib/privateData.ts');
    expect(priv).toContain('calm.pinPendingSave.${userId}');
  });
});
