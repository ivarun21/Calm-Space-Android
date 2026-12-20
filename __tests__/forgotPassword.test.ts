import { readFileSync } from 'fs';
import { join } from 'path';
import {
  createResetOtpRow,
  revealResetOtp,
  maskEmail,
  requestPasswordReset,
  resetPasswordWithOtp,
  validateForgotPasswordDetails,
  verifyTableResetOtp,
} from '@/lib/forgotPassword';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');
const good = {
  email: 'Student@Example.com',
  registrationNumber: '241300001',
  dateOfBirth: '2004-05-06',
  phoneNumber: '+91 90000 00002',
};

describe('forgot password', () => {
  it('validates and normalises the details', () => {
    const checked = validateForgotPasswordDetails(good);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.value.email).toBe('student@example.com');
      expect(checked.value.phoneNumber).toBe('919000000002');
    }
    expect(validateForgotPasswordDetails({ ...good, email: 'nope' }).ok).toBe(false);
    expect(validateForgotPasswordDetails({ ...good, dateOfBirth: '06-05-2004' }).ok).toBe(false);
    expect(validateForgotPasswordDetails({ ...good, phoneNumber: '123' }).ok).toBe(false);
  });

  it('sends the reset email only when details match', async () => {
    const checked = validateForgotPasswordDetails(good);
    if (!checked.ok) throw new Error('setup');
    const sent: string[] = [];
    const matchClient = {
      rpc: async () => ({ data: true, error: null }),
      auth: {
        resetPasswordForEmail: async (email: string) => {
          sent.push(email);
          return { error: null };
        },
      },
    };
    await expect(requestPasswordReset(checked.value, matchClient))
      .resolves.toEqual({ sent: true });
    expect(sent).toEqual(['student@example.com']);

    const noMatchClient = {
      rpc: async () => ({ data: false, error: null }),
      auth: {
        resetPasswordForEmail: async () => {
          throw new Error('must not send');
        },
      },
    };
    await expect(requestPasswordReset(checked.value, noMatchClient))
      .resolves.toEqual({ sent: false });
  });

  it('login links to forgot password, warning is shown, migration is rate limited', () => {
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(login).toContain("router.push('/forgot-password')");
    expect(login).toContain('Forgot Password?');
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(screen).toContain('cannot be opened with the');
    expect(screen).toContain('verifyTableResetOtp');
    expect(screen).toContain('5 minutes and only once');
    const migration = read(
      'supabase/migrations/20261220_forgot_password_details.sql',
    );
    expect(migration).toContain('verify_password_reset_details');
    expect(migration).toContain('v_recent >= 5');
    expect(migration).toContain('date_of_birth');
    expect(migration).toContain('phone_number');
  });
});


describe('OTP table flow and boxes', () => {
  it('row pehle banti hai, sawal sahi hon tabhi code dikhta hai, match par password badalta hai', async () => {
    const checked = validateForgotPasswordDetails(good);
    if (!checked.ok) throw new Error('setup');
    const calls: string[] = [];
    const client = {
      rpc: async (name: string) => {
        calls.push(name);
        if (name === 'create_password_reset_otp') return { data: true, error: null };
        if (name === 'reveal_password_reset_otp') return { data: '452321', error: null };
        return { data: true, error: null };
      },
    };
    await expect(createResetOtpRow(good.email, client)).resolves.toBe(true);
    await expect(revealResetOtp(checked.value, client)).resolves.toBe('452321');
    await expect(verifyTableResetOtp(good.email, '452321', client)).resolves.toBe(true);
    await expect(resetPasswordWithOtp(good.email, '452321', 'NewPass123', client))
      .resolves.toBe(true);
    expect(calls).toEqual([
      'create_password_reset_otp',
      'reveal_password_reset_otp',
      'verify_password_reset_otp',
      'reset_password_with_otp',
    ]);

    const noMatch = { rpc: async () => ({ data: null, error: null }) };
    await expect(revealResetOtp(checked.value, noMatch)).resolves.toBeNull();
    const wrong = { rpc: async () => ({ data: false, error: null }) };
    await expect(verifyTableResetOtp(good.email, '000000', wrong)).resolves.toBe(false);
    await expect(resetPasswordWithOtp(good.email, '000000', 'NewPass123', wrong))
      .resolves.toBe(false);
  });

  it('har 6-digit jagah sirf boxes, dusra input box nahi', () => {
    for (const file of [
      'src/features/auth/screens/ForgotPasswordScreen.tsx',
      'components/RecoveryPinGate.tsx',
      'components/settings/MfaSettingsSection.tsx',
      'app/_layout.tsx',
    ]) {
      const src = read(file);
      expect(src).toContain('PinBoxes');
      expect(src).not.toContain('placeholder="6-digit code"');
      expect(src).not.toContain("'6-digit code', {");
    }
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    // Row pehle, sawal baad mein, code tabhi dikhe jab sawal sahi.
    expect(screen).toContain('createResetOtpRow');
    expect(screen).toContain('revealResetOtp');
    expect(screen).toContain('shownCode');
    expect(screen).not.toContain('sendResetOtp');
    expect(screen).not.toContain('resetPasswordForEmail');
  });

  it('migration mein OTP table, random, lock aur same-day niyam hai', () => {
    const migration = read(
      'supabase/migrations/20261220_otp_table_forgot_password.sql',
    );
    expect(migration).toContain('create table if not exists public.password_reset_otps');
    expect(migration).toContain('random()');
    expect(migration).toContain("interval '30 minutes'");
    expect(migration).toContain('v_recent >= 5');
    expect(migration).toContain('Asia/Kolkata');
    expect(migration).toContain("interval '5 minutes'");
    expect(migration).toContain('used_at');
    expect(migration).toContain('reset_password_with_otp');
    expect(migration).toContain('reveal_password_reset_otp');
  });

  it('settings change password ka kram current, new, confirm hai', () => {
    for (const file of [
      'src/features/student/screens/StudentChangePasswordScreen.tsx',
      'src/features/expert/screens/ExpertChangePasswordScreen.tsx',
      'src/features/admin/screens/AdminChangePasswordScreen.tsx',
    ]) {
      const src = read(file);
      const current = src.indexOf('Current Password');
      const next = src.indexOf('New Password');
      const confirm = src.indexOf('Confirm New Password');
      expect(current).toBeGreaterThan(-1);
      expect(next).toBeGreaterThan(current);
      expect(confirm).toBeGreaterThan(next);
    }
  });
});

describe('masked email', () => {
  it('shows first letter, XXX and domain only', () => {
    expect(maskEmail('varunking@gmail.com')).toBe('vXXX@gmail.com');
    expect(maskEmail('a@sgtuniversity.org')).toBe('aXXX@sgtuniversity.org');
    expect(maskEmail('not-an-email')).toBe('your email');
  });
});
