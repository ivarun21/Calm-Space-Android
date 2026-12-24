import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Varun (21 Dec 2026) PIN logic: naya account bane to PIN, jiska
// PIN set nahi use login ke baad PIN set karna hoga tabhi aage
// jayega, login se pehle PIN kabhi nahi, Settings mein PIN change
// option nahi, PIN screen sirf Forgot Password ke baad app entry
// par, naye account par, ya PIN set na ho tab. Iske alawa kabhi
// nahi.
describe('recovery PIN logic, Varun 21 Dec 2026', () => {
  it('settings mein PIN option kahin nahi hai', () => {
    const shared = read('components/settings/AccountSettingsSection.tsx');
    expect(shared).not.toContain('RecoveryPinSettings');
    expect(shared).not.toContain('Recovery PIN');
    for (const file of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      expect(read(file)).toContain('AccountSettingsSection');
    }
  });

  it('naya account PIN set karta hai, gate login ke baad hi hai', () => {
    const register = read('src/features/auth/screens/StudentRegisterScreen.tsx');
    expect(register).not.toContain('Set Your Security PIN');
    // PIN submit par turant home, save peeche chalta hai.
    expect(register).not.toContain('saveRecoveryPinInBackground');
    const layout = read('app/_layout.tsx');
    // Gate sirf signed-in protected area mein lagta hai, login se
    // pehle kabhi nahi.
    expect(layout).toContain("['student', 'expert', 'admin'].includes(segments[0] ?? '')");
    expect(layout).toContain('<RecoveryPinGate');
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('Set Your Security PIN');
    expect(gate).toContain('Enter Your Security PIN');
  });

  it('PIN set na ho to set, forgot password ke baad restore, bypass nahi', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    // PIN set na ho to set screen turant, key ka wait nahi;
    // save peeche chal raha ho to dobara nahi dikhta.
    expect(gate).toContain("if (!hasPin) {");
    expect(gate).toContain("setMode('set');");
    expect(gate).toContain('isRecoveryPinSavePending(userId)');
    expect(gate).toContain('saveRecoveryPinInBackground(userId, email, enteredPin)');
    // Restore page local flag se turant, server check peeche:
    // PIN set na ho to details page par jata hai.
    expect(gate).toContain("setMode('restore');");
    expect(gate).toContain("setMode('forgot-details');");
    // Back ya network fail par gate nahi hatta.
    expect(gate).toContain("BackHandler.addEventListener('hardwareBackPress', () => true)");
    expect(gate).toContain("if (hasPin === null) throw new Error('PIN check pending');");
    expect(gate).not.toContain('Please Try Again');
    // Forgot PIN button PIN box mein hi hamesha dikhta hai.
    expect(gate).not.toContain('pinWrong');
    expect(gate).toContain("{link('Forgot PIN?', startForgotPin)}");
    expect(gate).toContain('restoreKeyPairWithDetails');
    expect(gate).toContain("'forgot-newpin'");
  });

  it('forgot password ke andar PIN step nahi hai', () => {
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(screen).not.toContain('pinWrong');
    expect(screen).not.toContain('Restore My Data');
    expect(screen).toContain("setStep('done')");
  });
});
