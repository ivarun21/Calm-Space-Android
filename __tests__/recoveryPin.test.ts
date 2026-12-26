import { readFileSync } from 'fs';
import { join } from 'path';
import { deriveKeyPair } from '@/lib/privateData';
import {
  isValidRecoveryPin,
  unwrapKeyPairWithPin,
  wrapKeyPairWithPin,
} from '@/lib/recoveryPin';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('recovery PIN', () => {
  it('only accepts 6 digits', () => {
    expect(isValidRecoveryPin('123456')).toBe(true);
    expect(isValidRecoveryPin('1234')).toBe(false);
    expect(isValidRecoveryPin('123')).toBe(false);
    expect(isValidRecoveryPin('12a4')).toBe(false);
  });

  it('PIN wraps the key, wrong PIN does not open it', async () => {
    const pair = deriveKeyPair('student@example.com', 'old-password-1');
    const wrapped = await wrapKeyPairWithPin('student@example.com', '432156', pair);
    expect(wrapped).toBeTruthy();
    const restored = await unwrapKeyPairWithPin(
      'student@example.com', '432156', wrapped as string,
    );
    expect(restored?.secretKey).toEqual(pair.secretKey);
    expect(restored?.publicKey).toEqual(pair.publicKey);
    await expect(unwrapKeyPairWithPin(
      'student@example.com', '999999', wrapped as string,
    )).resolves.toBeNull();
  }, 60000);

  it('settings hides PIN, migration limits attempts and records OTP use', () => {
    // PIN section aur uska note Settings mein nahi dikhta, kisi
    // panel mein nahi (chaaron panel yahi shared section use karte
    // hain, Peer student settings use karta hai).
    const settings = read('components/settings/AccountSettingsSection.tsx');
    expect(settings).not.toContain('RecoveryPinSettings');
    expect(settings).not.toContain('Recovery PIN');
    const migration = read('supabase/migrations/20261220_recovery_pin_otp.sql');
    expect(migration).toContain('recovery_pin_attempts');
    expect(migration).toContain('v_recent >= 5');
    expect(migration).toContain('password_reset_otp_uses');
    expect(migration).toContain('mark_reset_otp_used');
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(screen).toContain('checkInAppResetOtp');
    expect(screen).toContain('requestInAppResetOtp');
    // PIN Forgot Password ke andar nahi, app entry wale gate par hai.
    expect(screen).not.toContain('restoreKeyPairWithPin');
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('restoreKeyPairWithPin');
    expect(gate).toContain('sendResetOtpDetailed(email)');
  });
});

describe('recovery PIN gate, registration and PIN forgot', () => {
  it('registration sets PIN, login gate sets/restores, help same form all panels', () => {
    const register = read('src/features/auth/screens/StudentRegisterScreen.tsx');
    expect(register).toContain('Security PIN');
    // PIN submit par turant home, save peeche chalta hai.
    expect(register).not.toContain('saveRecoveryPinInBackground');
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('Set Your Security PIN');
    // PIN set na ho to set screen turant dikhti hai, key ka wait
    // nahi; save peeche retry ke saath chalta hai. Save fail ho
    // to bhi PIN page wapas nahi aata (Varun, 25 Dec 2026):
    // PIN phone par rakha rehta hai aur internet aate hi apne
    // aap database mein save ho jata hai.
    expect(gate).toContain("if (!hasPin) {");
    expect(gate).toContain('isRecoveryPinSavePending(userId)');
    expect(gate).not.toContain('onRecoveryPinSaveFailed');
    expect(gate).toContain('resumePendingRecoveryPinSave(userId)');
    expect(gate).toContain('saveRecoveryPinInBackground(userId, email, enteredPin)');
    expect(gate).toContain('Enter Your Security PIN');
    expect(gate).toContain('Forgot PIN');
    expect(gate).toContain('restoreKeyPairWithDetails');
    expect(gate).toContain('Send a New Code');
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('RecoveryPinGate');
    // Settings Need Help aur login Help ek hi /help form kholte hain,
    // student prefs + expert/admin all mein shared section hai.
    const settings = read('components/settings/AccountSettingsSection.tsx');
    expect(settings).toContain("router.push('/help' as never)");
    expect(settings).toContain('Need Help');
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(login).toContain("router.push('/help')");
    for (const file of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      expect(read(file)).toContain('AccountSettingsSection');
    }
    const help = read('src/features/public/screens/HelpScreen.tsx');
    expect(help).toContain(".from('help')");
  });

  it('key overwrite guard, second wrap migration, unlimited OTP resend', () => {
    const priv = read('lib/privateData.ts');
    expect(priv).toContain('getKeyRecoveryNeeded');
    expect(priv).toContain('overwrite karna purana encrypted data kho dega');
    const migration = read('supabase/migrations/20261220_recovery_pin_reset.sql');
    expect(migration).toContain('get_account_recovery_wrap');
    expect(migration).toContain('password_reset_otp_uses');
    expect(migration).toContain("interval '15 minutes'");
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(screen).toContain('Get a New OTP');
    expect(screen).toContain('Go to Log-In');
    expect(screen).toContain('markKeyRecoveryNeeded');
    expect(screen).toContain('nothing is');
  });
});
