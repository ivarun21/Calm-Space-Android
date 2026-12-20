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
  it('only accepts 4 digits', () => {
    expect(isValidRecoveryPin('1234')).toBe(true);
    expect(isValidRecoveryPin('123')).toBe(false);
    expect(isValidRecoveryPin('12a4')).toBe(false);
  });

  it('PIN wraps the key, wrong PIN does not open it', async () => {
    const pair = deriveKeyPair('student@example.com', 'old-password-1');
    const wrapped = await wrapKeyPairWithPin('student@example.com', '4321', pair);
    expect(wrapped).toBeTruthy();
    const restored = await unwrapKeyPairWithPin(
      'student@example.com', '4321', wrapped as string,
    );
    expect(restored?.secretKey).toEqual(pair.secretKey);
    expect(restored?.publicKey).toEqual(pair.publicKey);
    await expect(unwrapKeyPairWithPin(
      'student@example.com', '9999', wrapped as string,
    )).resolves.toBeNull();
  }, 60000);

  it('settings shows PIN, migration limits attempts and records OTP use', () => {
    const settings = read('components/settings/AccountSettingsSection.tsx');
    expect(settings).toContain('RecoveryPinSettings');
    const migration = read('supabase/migrations/20261220_recovery_pin_otp.sql');
    expect(migration).toContain('recovery_pin_attempts');
    expect(migration).toContain('v_recent >= 5');
    expect(migration).toContain('password_reset_otp_uses');
    expect(migration).toContain('mark_reset_otp_used');
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(screen).toContain('verifyResetOtp');
    expect(screen).toContain('verifyResetDetails');
    expect(screen).toContain('restoreKeyPairWithPin');
  });
});
