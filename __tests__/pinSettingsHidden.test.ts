import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Varun (20 Dec 2026): Recovery PIN Settings mein nahi dikhega,
// chaaron panel mein nahi. Forgot PIN sirf Forgot Password flow
// mein, woh bhi PIN ek baar galat daalne ke baad. Phir security
// sawal sahi hon to naya PIN aur Confirm. Register ke baad PIN
// set wala waise hi.
describe('recovery PIN hidden from settings', () => {
  it('no panel settings shows the PIN section or its note', () => {
    const shared = read('components/settings/AccountSettingsSection.tsx');
    expect(shared).not.toContain('RecoveryPinSettings');
    expect(shared).not.toContain('Recovery PIN');
    for (const file of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      const screen = read(file);
      expect(screen).toContain('AccountSettingsSection');
      expect(screen).not.toContain('RecoveryPinSettings');
    }
    // Purani file ab kuch render nahi karti.
    const stub = read('components/settings/RecoveryPinSettings.tsx');
    expect(stub).toContain('return null');
    expect(stub).not.toContain('PinBoxes');
  });

  it('forgot password shows Forgot PIN only after a wrong PIN', () => {
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(screen).toContain('const [pinWrong, setPinWrong] = useState(false)');
    expect(screen).toContain('setPinWrong(true)');
    expect(screen).toContain('{pinWrong && (');
    expect(screen).toContain('Forgot PIN?');
    // Security sawal sahi hon to naya PIN aur Confirm.
    expect(screen).toContain("'forgot-pin-details'");
    expect(screen).toContain('submitForgotPinDetails');
    expect(screen).toContain('restoreKeyPairWithDetails');
    expect(screen).toContain("'new-pin'");
    expect(screen).toContain('label="New Recovery PIN"');
    expect(screen).toContain('label="Confirm PIN"');
    expect(screen).toContain('setRecoveryPin(userId, email, newPin)');
  });

  it('login gate also shows Forgot PIN only after a wrong PIN', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('const [pinWrong, setPinWrong] = useState(false)');
    expect(gate).toContain("{pinWrong && link('Forgot PIN?', startForgotPin)}");
    // Register ke baad PIN set aur purane user ka gate waise hi.
    expect(gate).toContain('Set Your Recovery PIN');
    const register = read('src/features/auth/screens/StudentRegisterScreen.tsx');
    expect(register).toContain('setRecoveryPin(pinSetup.userId');
  });
});
