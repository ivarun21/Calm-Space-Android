import { readFileSync } from 'fs';
import { join } from 'path';
import {
  abandonPasswordReset,
  maskEmail,
  requestPasswordReset,
  resetOtpErrorMessage,
  sendResetOtp,
  sendResetOtpDetailed,
  updatePasswordAfterOtp,
  validateForgotPasswordDetails,
  validateForgotSecurityDetails,
  verifyResetDetails,
  verifyResetOtp,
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
      expect(checked.value.phoneNumber).toBe('9000000002');
    }
    expect(validateForgotPasswordDetails({ ...good, email: 'nope' }).ok).toBe(false);
    expect(validateForgotPasswordDetails({ ...good, dateOfBirth: '06-05-2004' }).ok).toBe(false);
    expect(validateForgotPasswordDetails({ ...good, dateOfBirth: '31/02/2004' }).ok).toBe(false);
    expect(validateForgotPasswordDetails({ ...good, phoneNumber: '123' }).ok).toBe(false);
    // Sahi details format ki wajah se reject na hon: DD/MM/YYYY DOB,
    // 0 wala phone aur spaces wala registration bhi chalega.
    const indian = validateForgotPasswordDetails({
      email: ' Student@Example.com ',
      registrationNumber: '2413 00001',
      dateOfBirth: '06/05/2004',
      phoneNumber: '090000 00002',
    });
    expect(indian.ok).toBe(true);
    if (indian.ok) {
      expect(indian.value.dateOfBirth).toBe('2004-05-06');
      expect(indian.value.phoneNumber).toBe('9000000002');
      expect(indian.value.registrationNumber).toBe('241300001');
    }
    // Security sawal email se pehle aate hain, isliye unka check
    // email ke bina bhi hota hai.
    expect(validateForgotSecurityDetails({
      registrationNumber: good.registrationNumber,
      dateOfBirth: '06/05/2004',
      phoneNumber: good.phoneNumber,
    }).ok).toBe(true);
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
    // Reset ke baad entry par security PIN ek baar manga jata hai.
    expect(screen).toContain('ask for your security PIN');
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


describe('OTP email par, app mein nahi', () => {
  it('code email se jata hai, galat code par kuch nahi badalta', async () => {
    const sent: string[] = [];
    const client = {
      auth: {
        resetPasswordForEmail: async (email: string) => {
          sent.push(email);
          return { error: null };
        },
        verifyOtp: async ({ token }: { token: string }) => (
          token === '452321'
            ? { data: { session: { access_token: 'x' } }, error: null }
            : { data: { session: null }, error: new Error('bad') }
        ),
        updateUser: async () => ({ error: null }),
        signOut: async () => ({ error: null }),
      },
      rpc: async () => ({ data: true, error: null }),
    };
    await expect(sendResetOtp(good.email, client)).resolves.toBe(true);
    expect(sent).toEqual(['student@example.com']);
    await expect(verifyResetOtp(good.email, '000000', client)).resolves.toBe(false);
    await expect(verifyResetOtp(good.email, '452321', client)).resolves.toBe(true);

    const broken = {
      auth: {
        resetPasswordForEmail: async () => ({ error: new Error('smtp') }),
      },
    };
    await expect(sendResetOtp(good.email, broken)).resolves.toBe(false);
  });

  it('code na jaye to asli wajah dikhti hai, ek hi message nahi', async () => {
    const clientWith = (error: unknown) => ({
      auth: { resetPasswordForEmail: async () => ({ error }) },
    });
    // Bina custom SMTP ke Supabase team ke bahar email nahi bhejta.
    const notReady = await sendResetOtpDetailed(good.email, clientWith(
      Object.assign(new Error('Email address not authorized'),
        { code: 'email_address_not_authorized', status: 400 }),
    ));
    expect(notReady).toEqual({ sent: false, reason: 'email_not_ready' });
    expect(resetOtpErrorMessage(notReady)).toContain('Support Team');
    const limited = await sendResetOtpDetailed(good.email, clientWith(
      Object.assign(new Error('email rate limit exceeded'),
        { code: 'over_email_send_rate_limit', status: 429 }),
    ));
    expect(limited).toEqual({ sent: false, reason: 'rate_limited' });
    expect(resetOtpErrorMessage(limited)).toContain('Too many codes');
    const offline = await sendResetOtpDetailed(good.email, {
      auth: {
        resetPasswordForEmail: async () => {
          throw new Error('Network request failed');
        },
      },
    });
    expect(offline).toEqual({ sent: false, reason: 'network' });
    // Template me code hona zaroori hai, default sirf link bhejta hai.
    const template = read('supabase/email-templates/recovery-otp.html');
    expect(template).toContain('{{ .Token }}');
  });

  it('password sirf New screen poori karne par badalta hai, back par nahi', async () => {
    const calls: string[] = [];
    const client = {
      auth: {
        updateUser: async ({ password }: { password: string }) => {
          calls.push(`update:${password}`);
          return { error: null };
        },
        signOut: async () => {
          calls.push('signOut');
          return { error: null };
        },
      },
    };
    // Back wala raasta: sirf session band, password update kabhi nahi.
    await abandonPasswordReset(client);
    expect(calls).toEqual(['signOut']);
    await expect(updatePasswordAfterOtp('NewPass123', client)).resolves.toBe(true);
    expect(calls).toEqual(['signOut', 'update:NewPass123']);

    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    const submit = screen.indexOf('const submitPassword');
    const update = screen.indexOf('updatePasswordAfterOtp(newPassword)');
    expect(update).toBeGreaterThan(submit);
    expect(screen).toContain('abandonPasswordReset');
    expect(screen).toContain('hardwareBackPress');
    expect(screen).not.toContain('resetPasswordWithOtp');
  });

  it('har 6-digit jagah sirf boxes, code app mein kahin nahi dikhta', () => {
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
    for (const file of [
      'src/features/auth/screens/ForgotPasswordScreen.tsx',
      'components/RecoveryPinGate.tsx',
    ]) {
      const src = read(file);
      expect(src).toContain('sendResetOtp');
      expect(src).toContain('verifyResetOtp');
      expect(src).toContain('sent to');
      expect(src).not.toContain('shownCode');
      expect(src).not.toContain('revealResetOtp');
      expect(src).not.toContain('createResetOtpRow');
      expect(src).not.toContain('codeCard');
    }
  });

  it('migration purani table wali raah band karti hai', () => {
    const migration = read(
      'supabase/migrations/20261220_otp_email_only.sql',
    );
    expect(migration).toContain('revoke all on function public.reveal_password_reset_otp');
    expect(migration).toContain('revoke all on function public.reset_password_with_otp');
    expect(migration).toContain('from public, anon, authenticated');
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


describe('details check ki wajah saaf milti hai', () => {
  const checked = validateForgotPasswordDetails(good);
  if (!checked.ok) throw new Error('setup');

  it('matched, mismatch, rate limit aur error alag hain', async () => {
    const clientFor = (data: unknown, error: unknown = null) => ({
      rpc: async () => ({ data, error }),
    });
    await expect(verifyResetDetails(checked.value, clientFor('matched')))
      .resolves.toBe('matched');
    await expect(verifyResetDetails(checked.value, clientFor('mismatch')))
      .resolves.toBe('mismatch');
    await expect(verifyResetDetails(checked.value, clientFor('rate_limited')))
      .resolves.toBe('rate_limited');
    await expect(verifyResetDetails(
      checked.value, clientFor(null, { code: 'XX000', message: 'boom' }),
    )).resolves.toBe('error');
  });

  it('naya check server par na ho to purana boolean wala chalta hai', async () => {
    const calls: string[] = [];
    const client = {
      rpc: async (name: string) => {
        calls.push(name);
        return name.endsWith('_v2')
          ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
          : { data: true, error: null };
      },
    };
    await expect(verifyResetDetails(checked.value, client)).resolves.toBe('matched');
    expect(calls).toEqual([
      'verify_password_reset_details_v2',
      'verify_password_reset_details',
    ]);
  });

  it('order: security sawal pehle, email baad mein, phir code', () => {
    const screen = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(screen).toContain("useState<Step>('details')");
    expect(screen).toContain('First answer these security questions');
    expect(screen).toContain('Now enter the email you use to log in');
    expect(screen).toContain("button('Send Code', submitEmail)");
    const details = screen.indexOf('const submitDetails');
    const email = screen.indexOf('const submitEmail');
    const verify = screen.indexOf('verifyResetDetails(checked.value)');
    const send = screen.indexOf('sendResetOtpDetailed(checked.value.email)');
    expect(details).toBeGreaterThan(-1);
    expect(email).toBeGreaterThan(details);
    expect(verify).toBeGreaterThan(email);
    expect(send).toBeGreaterThan(verify);
    // Galat details par code kabhi nahi jata.
    expect(screen).toContain("matched !== 'matched'");
    const migration = read(
      'supabase/migrations/20261222_forgot_password_details_fix.sql',
    );
    expect(migration).toContain('verify_password_reset_details_v2');
    expect(migration).toContain("'rate_limited'");
    expect(migration).toContain('stored_dob is null');
  });
});

describe('masked email', () => {
  it('shows first letter, XXX and domain only', () => {
    expect(maskEmail('varunking@gmail.com')).toBe('vXXX@gmail.com');
    expect(maskEmail('a@sgtuniversity.org')).toBe('aXXX@sgtuniversity.org');
    expect(maskEmail('not-an-email')).toBe('your email');
  });
});
