import { readFileSync } from 'fs';
import { join } from 'path';
import {
  maskEmail,
  requestPasswordReset,
  validateForgotPasswordDetails,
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
    expect(screen).toContain('verifyResetOtp');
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


describe('masked email', () => {
  it('shows first letter, XXX and domain only', () => {
    expect(maskEmail('varunking@gmail.com')).toBe('vXXX@gmail.com');
    expect(maskEmail('a@sgtuniversity.org')).toBe('aXXX@sgtuniversity.org');
    expect(maskEmail('not-an-email')).toBe('your email');
  });
});
