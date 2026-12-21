import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Varun (21 Dec 2026): Recovery PIN ka Settings option chaaron
// panel mein wapas. Forgot Password ke andar PIN nahi;
// password ke baad app entry par security PIN, PIN bhool jaye to
// wahan Forgot PIN (galat PIN ke baad), security sawal aur email
// code se naya PIN. Register ke baad PIN set wala waise hi.
describe('recovery PIN in settings, gate after entry', () => {
  it('every panel settings shows the Recovery PIN option', () => {
    const shared = read('components/settings/AccountSettingsSection.tsx');
    expect(shared).toContain('RecoveryPinSettings');
    for (const file of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      const screen = read(file);
      expect(screen).toContain('AccountSettingsSection');
    }
    const section = read('components/settings/RecoveryPinSettings.tsx');
    expect(section).toContain('Recovery PIN');
    expect(section).toContain('label="Current PIN"');
    expect(section).toContain('label="New Recovery PIN"');
    expect(section).toContain('label="Confirm Recovery PIN"');
    expect(section).toContain('restoreKeyPairWithPin(userId, email, currentPin)');
    expect(section).toContain('setRecoveryPin(userId, email, newPin)');
  });

  it('forgot password has no PIN step; entry gate asks PIN and Forgot PIN', () => {
    // Varun (20 Dec 2026): Forgot Password ke andar PIN galat wala
    // nahi. Password ho jaye, app entry par security PIN maange,
    // PIN bhool jaye to wahan Forgot PIN, security sawal aur
    // email code se naya PIN.
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(screen).not.toContain('pinWrong');
    expect(screen).not.toContain('forgot-pin-details');
    expect(screen).not.toContain("'new-pin'");
    expect(screen).not.toContain('Restore My Data');
    expect(screen).toContain("setStep('done')");
    expect(screen).toContain('security');
    expect(screen).toContain('Forgot PIN option will appear');
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('Enter Your Recovery PIN');
    expect(gate).toContain("'forgot-details'");
    expect(gate).toContain('submitForgotDetails');
    expect(gate).toContain('sendResetOtp(email)');
    expect(gate).toContain('maskEmail(email)');
    expect(gate).toContain('verifyResetOtp(email, otp)');
    expect(gate).toContain('restoreKeyPairWithDetails');
    expect(gate).toContain("'forgot-newpin'");
    expect(gate).toContain('label="Confirm PIN"');
    expect(gate).toContain('setRecoveryPin(userId, email, pin)');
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
