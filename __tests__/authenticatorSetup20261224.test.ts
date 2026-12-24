// Authenticator setup regression (24 Dec 2026): tapping setup showed
// "Authenticator Setup is not available right now" for every failure.
// Root causes covered here: Settings never loaded the factor list, a
// verified factor was enrolled over again, a stale unverified factor
// held the friendly name, and real Supabase errors were masked.
import * as fs from 'fs';
import * as path from 'path';
import { enrollmentErrorMessage, startMfaEnrollment } from '@/lib/mfa';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({
  SUPABASE_URL: 'https://example.supabase.co',
  supabase: {
    auth: {
      mfa: {
        listFactors: jest.fn(),
        getAuthenticatorAssuranceLevel: jest.fn(),
        enroll: jest.fn(),
        unenroll: jest.fn(),
        challengeAndVerify: jest.fn(),
      },
    },
  },
}));

const auth = supabase.auth as unknown as { mfa: Record<string, jest.Mock> };

const enrollmentData = {
  id: 'factor-new',
  totp: { qr_code: '<svg/>', secret: 'SECRET', uri: 'otpauth://totp/Calm' },
};

beforeEach(() => {
  jest.clearAllMocks();
  auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
    data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null,
  });
  auth.mfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
  auth.mfa.unenroll.mockResolvedValue({ data: {}, error: null });
  auth.mfa.enroll.mockResolvedValue({ data: enrollmentData, error: null });
});

describe('startMfaEnrollment', () => {
  it('opens setup when no factor exists', async () => {
    const result = await startMfaEnrollment();
    expect(result.ok).toBe(true);
    expect(auth.mfa.enroll).toHaveBeenCalledTimes(1);
  });

  it('does not enroll over a verified factor', async () => {
    auth.mfa.listFactors.mockResolvedValue({
      data: { totp: [{ id: 'f1', friendly_name: 'x', status: 'verified' }] },
      error: null,
    });
    const result = await startMfaEnrollment();
    expect(result).toEqual({
      ok: false, error: 'Authenticator is already on for this account.',
    });
    expect(auth.mfa.enroll).not.toHaveBeenCalled();
  });

  it('retries with a fresh name when a stale factor holds the friendly name', async () => {
    auth.mfa.enroll
      .mockResolvedValueOnce({
        data: null,
        error: { message: 'A factor with the friendly name Calm Space authenticator already exists' },
      })
      .mockResolvedValueOnce({ data: enrollmentData, error: null });
    const result = await startMfaEnrollment();
    expect(result.ok).toBe(true);
    expect(auth.mfa.enroll).toHaveBeenCalledTimes(2);
    const retryName = auth.mfa.enroll.mock.calls[1][0].friendlyName as string;
    expect(retryName).not.toBe('Calm Space authenticator');
  });

  it('says plainly when Supabase has TOTP enrollment switched off', async () => {
    auth.mfa.enroll.mockResolvedValue({
      data: null, error: { message: 'MFA enroll is disabled for TOTP' },
    });
    const result = await startMfaEnrollment();
    expect(result).toEqual({
      ok: false,
      error: 'Authenticator setup is not available right now. It may need to be enabled for this app first.',
    });
  });
});

describe('enrollmentErrorMessage', () => {
  it('maps each real cause to its own message', () => {
    expect(enrollmentErrorMessage({ message: 'Maximum number of factors reached' }))
      .toContain('Too many');
    expect(enrollmentErrorMessage({ message: 'Invalid JWT' }))
      .toContain('sign in again');
    expect(enrollmentErrorMessage({ message: 'Network request failed' }))
      .toContain('internet');
    expect(enrollmentErrorMessage({ message: 'something else' }))
      .toContain('try again');
  });
});

describe('MfaSettingsSection factor loading', () => {
  it('loads the factor list so an ON authenticator shows as ON', () => {
    const section = fs.readFileSync(
      path.join(__dirname, '..', 'components/settings/MfaSettingsSection.tsx'),
      'utf8',
    );
    expect(section).toContain('getMfaState(true)');
    expect(section).not.toContain('getMfaState()');
  });
});
